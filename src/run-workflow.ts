import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import { readOptional } from "./files.js";
import { AgentCallError, STAGE_NAMES, type AgentCall, type AgentResult, type Agent, type Effort, type Finding, type PausableStage, type Review, type TokenUsage } from "./agent.js";
import { loadCodingStandards } from "./coding-standards.js";
import { loadConfig, type Config } from "./config.js";
import { runGate, writeGateLog, type GateResult } from "./gate.js";
import { baseOf, createIssueStore, mergeIssueFile, checkIssue, checkSpec, type BlockedIssue, type Issue, type IssueStore, type PausedAt } from "./issue-store.js";
import { fenced } from "./markdown.js";
import { buildBodyWriterPrompt, buildImplementerPrompt, buildResumePrompt, buildReviewPrompt } from "./prompt.js";
import { createGitHubPublisher, type Publisher, type PullRequestStatus } from "./publisher.js";
import { buildPullRequestBody, buildWrittenPullRequestBody, stackedOnText, truncateStart, type PullRequestBodyInput, type StackedOnBaseIssue } from "./pull-request-body.js";
import { formatNextSteps, formatUnmergedFiles, type StoppedIssue } from "./next-steps.js";
import { formatUsage, sumUsage, type IssueUsage } from "./usage.js";

const exec = promisify(execFile);

const DEFAULT_COUNT = 1;

export interface RunOptions {
  repoDir: string;
  agent: Agent;
  /** The project config. Defaults to the one read from `repoDir`. */
  config?: Config;
  store?: IssueStore;
  /** Publishes Pull Requests and reads their state, when `config.pullRequest` is on. Defaults to `git` and `gh`. */
  publisher?: Publisher;
  /**
   * Branch the Issue branch starts from, unless it is a Stacked Issue, and the branch the Run pulls and detects merges
   * into. Defaults to the current branch.
   */
  targetBranch?: string;
  /** The most Issues this Run processes, one after another. Defaults to 1. */
  count?: number;
  /**
   * The name of a Spec's directory under `.scratch/`: the Run sees only that Spec's Issues. A Spec without Issues is
   * refused before anything changes. Ignored when `store` is given. Defaults to every Spec.
   */
  spec?: string;
  /**
   * The number of the one Issue this Run works on, as `7` or `07`, instead of the next ready one. Needs `spec`, since
   * numbers repeat between Specs, and can't be combined with `count`. A number the Spec doesn't have is refused before
   * anything changes; an Issue that can't start is refused after catch-up, with `RunResult.refused` saying why.
   */
  issue?: string;
  /**
   * Runs the Implementer on the Issue named with `issue` even when its branch already has commits, as for an Issue that
   * failed and that the human corrected. The commits stay, and the Implementer adds to them. Needs `issue`. Changes
   * nothing for an Issue whose branch has no commits yet, or one that is `paused`.
   */
  reimplement?: boolean;
  log?: (line: string) => void;
}

/** What every outcome of an Issue carries. `usage` holds only the stages this Run called. */
interface IssueOutcomeDetails {
  issue: Issue;
  branch: string;
  usage: IssueUsage;
}

type ReviewedIssue = IssueOutcomeDetails & { review: Review };

/** What happened when the Run tried to publish the Issue as a Pull Request. */
export type PublishResult = { published: true; url: string; error?: string } | { published: false; error: string };

/**
 * Whether the body writer wrote the Pull Request's body. When it did not, the deterministic body was used,
 * and `limitReached` says whether the usage limit was why, which ends the Run after this Issue.
 */
export type BodyWriterResult = { written: true } | { written: false; reason: string; limitReached: boolean };

export type IssueResult =
  | ({
      outcome: "awaiting-merge";
      /** Absent when `pullRequest` is off. */
      pullRequest?: PublishResult;
      /** Absent when `pullRequest` is off. */
      bodyWriter?: BodyWriterResult;
    } & ReviewedIssue)
  | ({ outcome: "spec-disagreement" } & ReviewedIssue)
  | ({ outcome: "gate-failed"; gate: GateResult } & ReviewedIssue)
  | ({ outcome: "critical-unfixed"; unfixedCritical: Finding[] } & ReviewedIssue)
  | ({ outcome: "paused"; pausedAt: PausedAt } & IssueOutcomeDetails)
  /** The Review Session returned no valid Findings block, so the Issue went to `ready-for-human` without the Gate. */
  | ({ outcome: "review-failed" } & IssueOutcomeDetails)
  /** A Stacked Issue whose `Stacked on:` branch is gone locally, so it went to `ready-for-human` without being worked on. */
  | ({ outcome: "base-missing"; base: string } & IssueOutcomeDetails)
  /**
   * With `"stack": "run"`, a `ready-for-agent` Issue whose `Stacked on:` branch is no longer the top of the Stack, so it
   * went to `ready-for-human` without being worked on. `top` is the top's branch, or the target branch when the Stack is empty.
   */
  | ({
      outcome: "base-moved";
      base: string;
      top: string;
      /** The way out, for the Next steps: rebase onto the top, or restart on it. */
      nextStep: string;
    } & IssueOutcomeDetails)
  /**
   * A reused branch behind its base whose merge with the base conflicts outside the Issue file, or fails, so it went to
   * `ready-for-human` before the Review Session, with the branch left as it was. `conflicts` is empty when the merge failed
   * for another reason.
   */
  | ({ outcome: "base-conflict"; base: string; conflicts: string[]; nextStep: string } & IssueOutcomeDetails);

export interface RunResult {
  /** The Issues this Run processed, in order. Empty when none was ready. */
  issues: IssueResult[];
  /** The Issues the Run's catch-up step marked `done` in the working copy, which the human Lands with `land-done`. */
  done: Issue[];
  /** Why the Issue named with `issue` was not worked on. Absent when it was, or when no Issue was named. */
  refused?: string;
}

/**
 * One Run: up to `count` ready Issues, strictly one after another. Each goes
 * through the Implementer, one Review Session, then the Gate. A paused Issue is
 * resumed first, in the stage it stopped in. A Gate failure, or a Critical Finding the
 * Review Session left unfixed, ends the Run, because later Issues may build on the
 * broken one; so does the usage limit, so the human decides when to spend the next window.
 * A Review Session that returns no valid Findings sends only its own Issue to the human.
 */
export async function runWorkflow(options: RunOptions): Promise<RunResult> {
  const log = options.log ?? ((line: string) => console.log(line));
  const count = options.count ?? DEFAULT_COUNT;
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`count must be a positive whole number, got ${count}.`);
  }
  if (options.reimplement && options.issue === undefined) throw new Error("reimplement needs issue, so that it only ever applies to a named Issue.");
  const named = options.issue === undefined ? undefined : issueNumber(options);
  if (options.spec !== undefined) await checkSpec(options.repoDir, options.spec);
  if (named !== undefined) await checkIssue(options.repoDir, options.spec!, options.issue!);
  const targetBranch = options.targetBranch ?? (await git(options.repoDir, "branch", "--show-current"));
  if (!targetBranch) throw new Error("No target branch: check out a branch, or pass targetBranch.");
  const config = options.config ?? (await loadConfig(options.repoDir));
  const store = options.store ?? createIssueStore(options.repoDir, { stack: config.stack, spec: options.spec });
  const publisher = options.publisher ?? createGitHubPublisher(options.repoDir);
  // A half-finished merge makes every pull fail, and a Run must not build on a conflicted file: stop before catch-up.
  const unmerged = await unmergedFiles(options.repoDir);
  if (unmerged.length > 0) {
    log(formatUnmergedFiles(unmerged));
    return { issues: [], done: [] };
  }
  if (config.stack !== false) await warnIfHeadBranchesKept(publisher, log);
  const context = { ...options, config, targetBranch, log, store, publisher };
  const caughtUp = await markMergedIssuesDone(context);

  const issues: IssueResult[] = [];
  let refused: string | undefined;
  try {
    if (named === undefined) await runIssues(issues, count, context, caughtUp.unstackable);
    else refused = await runNamedIssue(issues, named, context, caughtUp.unstackable);
  } finally {
    // Printed even when an Issue throws, so the cost of the Issues already finished is not lost.
    if (issues.length > 0) {
      log(["Usage this Run:", ...issues.map((r) => `Issue ${r.issue.id}: ${formatUsage(r.usage)}`)].join("\n"));
    }
  }
  const stopped: StoppedIssue[] = [
    ...caughtUp.stranded.map((issue) => ({ issue, status: "ready-for-human" as const })),
    ...issues.flatMap((r) => {
      const status = STOPPED_STATUS[r.outcome];
      if (!status) return [];
      return [r.outcome === "base-moved" || r.outcome === "base-conflict" ? { issue: r.issue, status, nextStep: r.nextStep } : { issue: r.issue, status }];
    }),
  ];
  log(
    formatNextSteps({
      done: caughtUp.done,
      awaitingMerge: await store.awaitingMerge(),
      alreadyMerged: caughtUp.alreadyMerged,
      catchUpFailure: caughtUp.failure,
      stopped,
      stack: config.stack,
      pullRequest: config.pullRequest,
      targetBranch,
    }),
  );
  return refused === undefined ? { issues, done: caughtUp.done } : { issues, done: caughtUp.done, refused };
}

/** The number `options.issue` names, after checking it is a number, `spec` is set and `count` is not. */
function issueNumber(options: RunOptions): number {
  if (!/^\d+$/.test(options.issue!) || Number(options.issue) < 1) throw new Error(`issue must be an Issue number such as 7 or 07, got ${JSON.stringify(options.issue)}.`);
  if (options.spec === undefined) throw new Error("issue needs spec: Issue numbers repeat between Specs.");
  if (options.count !== undefined) throw new Error("issue can't be combined with count: a Run with a named Issue works on that Issue alone.");
  return Number(options.issue);
}

/**
 * Works on the Issue numbered `number` alone, pushing its result onto `issues`, or returns why it can't start. Never
 * works on another Issue instead, even when one is `paused`.
 */
async function runNamedIssue(issues: IssueResult[], number: number, context: IssueContext, unstackable: Unstackable): Promise<string | undefined> {
  const { store, log, targetBranch } = context;
  const named = await store.named(number);
  const refuse = (reason: string): string => {
    log(`Not starting the named Issue: ${reason} The Run works on no other Issue instead.`);
    return reason;
  };
  if (named.kind === "missing") return refuse(`Spec ${JSON.stringify(context.spec)} has no Issue numbered ${number}.`);
  const { issue } = named;
  if (named.kind === "status") {
    return refuse(`Issue ${issue.id} is ${issue.status ?? "without a known status"}, and only a ready-for-agent or paused Issue can be worked on.`);
  }
  if (named.kind === "blocked") return refuse(blockedLines([named.blocked]).join(" ") || `Issue ${issue.id} can't start.`);
  for (const other of named.otherPaused) {
    log(`Issue ${other.id} is paused too, but this Run works on the named Issue ${issue.id}; a later Run resumes Issue ${other.id}.`);
  }
  // A paused Issue already has its work on its base, so only a new start is refused.
  const base = baseOf(issue, targetBranch);
  const unsafe = issue.status === "paused" ? undefined : unstackable.get(base);
  if (unsafe) return refuse(`Issue ${issue.id} would be stacked on Issue ${unsafe.issue.id}'s branch ${base}, but ${unsafe.reason}.`);
  issues.push(await runIssue(issue, context));
  return undefined;
}

/** The status each outcome that stops an Issue leaves it in. */
const STOPPED_STATUS: Record<IssueResult["outcome"], StoppedIssue["status"] | undefined> = {
  "awaiting-merge": undefined,
  "spec-disagreement": "needs-info",
  "gate-failed": "ready-for-human",
  "critical-unfixed": "ready-for-human",
  paused: "paused",
  "review-failed": "ready-for-human",
  "base-missing": "ready-for-human",
  "base-moved": "ready-for-human",
  "base-conflict": "ready-for-human",
};

const DELETE_HEAD_BRANCHES_SETTING = `"Automatically delete head branches" (Settings → General → Pull Requests)`;

/**
 * With stacking on, merging the bottom Pull Request must delete its branch so GitHub retargets the next one onto the
 * target branch. Only reads the setting: changing it is left to `init`, with the user's OK.
 */
async function warnIfHeadBranchesKept(publisher: Publisher, log: (line: string) => void): Promise<void> {
  const setting = await publisher.deletesHeadBranches();
  if (setting === "off") {
    log(
      `Warning: the repo's ${DELETE_HEAD_BRANCHES_SETTING} setting is off. With stacking on, merging the bottom Pull Request leaves the next one targeting a merged branch, so its merge never reaches the target branch. Turn the setting on before merging.`,
    );
  } else if (setting === "unknown") {
    log(`Warning: couldn't check the repo's ${DELETE_HEAD_BRANCHES_SETTING} setting. With stacking on, turn it on before merging.`);
  }
}

/**
 * Processes ready Issues one after another, pushing each result onto `issues` as it finishes. Never starts an Issue
 * on a base in `unstackable`: it stops the Run with a warning instead.
 */
async function runIssues(issues: IssueResult[], count: number, context: IssueContext, unstackable: Unstackable): Promise<void> {
  const { store, log, targetBranch } = context;
  while (issues.length < count) {
    const issue = await store.next();
    if (!issue) {
      const progress = issues.length === 0 ? "Nothing for a Run to do." : `Processed ${issues.length} of ${count}.`;
      log([`No Issue is ready for an agent. ${progress}`, ...blockedLines(await store.blocked())].join("\n"));
      break;
    }
    // A paused Issue already has its work on its base, so only a new start is refused.
    const base = baseOf(issue, targetBranch);
    const unsafe = issue.status === "paused" ? undefined : unstackable.get(base);
    if (unsafe) {
      log(
        `Warning: Issue ${issue.id} would be stacked on Issue ${unsafe.issue.id}'s branch ${base}, but ${unsafe.reason}, so the Run does not start it. Stopping the Run: no further Issues are started.`,
      );
      break;
    }
    const result = await runIssue(issue, context);
    issues.push(result);
    if (result.outcome === "gate-failed") {
      if (issues.length < count) log(`Stopping the Run: Issue ${issue.id} failed the Gate, so no further Issues are started.`);
      break;
    }
    if (result.outcome === "critical-unfixed") {
      if (issues.length < count) log(`Stopping the Run: Issue ${issue.id} has unfixed Critical Findings, so no further Issues are started.`);
      break;
    }
    const atLimit = result.outcome === "paused" || (result.outcome === "awaiting-merge" && result.bodyWriter?.written === false && result.bodyWriter.limitReached);
    if (atLimit) {
      if (issues.length < count) log(`Stopping the Run at the usage limit, so no further Issues are started.`);
      break;
    }
  }
}

/** Why each skipped Issue can't start, with the tops of the Stack named once when the Run can't pick one. */
function blockedLines(blocked: readonly BlockedIssue[]): string[] {
  const lines: string[] = [];
  const tops = blocked.find((b) => b.tops !== undefined)?.tops;
  if (tops !== undefined) {
    const named = tops.map((t) => `Issue ${t.id} (\`${t.branch}\`${t.pullRequest === undefined ? "" : `, ${t.pullRequest}`})`);
    lines.push(
      tops.length > 0
        ? `The Stack has ${tops.length} tops, so the Run can't tell which to build on: ${named.join(", ")}. Merge or close Pull Requests until one Stack remains.`
        : "The Stack has no top: every awaiting-merge Issue has an in-progress or paused Issue stacked on it. Finish or reset that Issue so the Run can find the top.",
    );
  }
  for (const b of blocked) {
    if (b.blockers.length === 0) continue;
    let line = `Issue ${b.id} is blocked by ${b.blockers.join(", ")}.`;
    if (b.tooManyToStack) line += ` It has ${b.blockers.length} unmerged blockers, and a Stacked Issue can have only one.`;
    if (b.outsideStack !== undefined) {
      const which = b.outsideStack.length === 1 ? `Blocker ${b.outsideStack[0]} is` : `Blockers ${b.outsideStack.join(", ")} are`;
      line += ` ${which} awaiting-merge but not in the Stack below the top, so Issue ${b.id}'s base would not have that work.`;
    }
    lines.push(line);
  }
  return lines;
}

/** The branches of `awaiting-merge` Issues a new Issue must not be stacked on, each with its Issue and why. */
type Unstackable = Map<string, { issue: Issue; reason: string }>;

/**
 * What the catch-up step did: the Issues it marked `done` or sent to `ready-for-human`, the branches not to stack on,
 * the Issues left `awaiting-merge` though their Pull Request is merged (with the branch it was merged into), and why
 * its pull failed, if it did.
 */
interface CaughtUp {
  done: Issue[];
  stranded: Issue[];
  unstackable: Unstackable;
  alreadyMerged: { issue: Issue; into: string }[];
  failure?: string;
}

type IssueContext = Omit<RunOptions, "config" | "count" | "log" | "store" | "targetBranch" | "publisher"> & {
  config: Config;
  targetBranch: string;
  log: (line: string) => void;
  store: IssueStore;
  publisher: Publisher;
};

/**
 * Moves each `awaiting-merge` Issue the human has merged to `done`. An Issue with a Pull Request is merged when
 * GitHub says it was merged into the target branch, which also sees squash merges; one without is merged when its
 * branch is in the target branch. A Pull Request merged into another branch, such as a Stacked Issue's Base Issue
 * branch, counts as merged once its merge commit or head commit is in the target branch on `origin`; until then it
 * leaves its Issue `awaiting-merge`. A Pull Request closed without merging makes its Issue `wontfix` and sends
 * every Issue above it in the Stack to `ready-for-human`, except those whose own Pull Request reached the target branch.
 *
 * Every state is read before anything is moved, so the outcome does not depend on the order Issues are visited in.
 *
 * Returns the Issues it marked `done` or sent to `ready-for-human`, and the Issues left `awaiting-merge` whose Pull
 * Request is merged, or whose state can't be read: no Issue may be stacked on them, since their branch is not unmerged
 * work the Run can build on.
 */
async function markMergedIssuesDone(context: IssueContext): Promise<CaughtUp> {
  const { repoDir, targetBranch, store, log, publisher, config } = context;
  /** Issues whose work is on the target branch: `pull` still needs its file caught up, `ready` does not. */
  const merged = { pull: [] as Issue[], ready: [] as Issue[] };
  const closed: Issue[] = [];
  /** Issues whose Pull Request was merged into a branch other than the target branch. */
  const elsewhere: { issue: Issue; status: PullRequestStatus }[] = [];
  const unstackable: Unstackable = new Map();
  for (const issue of await store.awaitingMerge()) {
    if (!issue.pullRequest) {
      if (await isMerged(repoDir, issue.branch, targetBranch)) merged.ready.push(issue);
      continue;
    }
    let status;
    try {
      status = await publisher.state(issue.pullRequest);
    } catch (error) {
      log(`Warning: could not read the state of Issue ${issue.id}'s Pull Request ${issue.pullRequest}, so it stays awaiting-merge: ${errorMessage(error)}`);
      unstackable.set(issue.branch, { issue, reason: `the Run could not tell whether its Pull Request ${issue.pullRequest} is merged (${errorMessage(error)})` });
      continue;
    }
    if (status.state === "CLOSED") {
      closed.push(issue);
      continue;
    }
    if (status.state !== "MERGED") continue;
    if (status.base !== targetBranch) {
      elsewhere.push({ issue, status });
      continue;
    }
    // The Issue file was committed onto the branch, so the merge brings it in: catch up first.
    (config.pullRequest ? merged.pull : merged.ready).push(issue);
  }
  const alreadyMerged: CaughtUp["alreadyMerged"] = [];
  const { reached, failure: fetchFailure } = await reachedTarget(elsewhere, context);
  for (const { issue, status } of elsewhere) {
    if (reached.has(issue)) {
      // Its work came to the target branch with the branch it was merged into, its Issue file with it.
      (config.pullRequest ? merged.pull : merged.ready).push(issue);
      continue;
    }
    log(
      `Warning: Issue ${issue.id}'s Pull Request ${issue.pullRequest} was merged into ${status.base}, not the target branch ${targetBranch}, so it stays awaiting-merge until ${status.base} is merged into ${targetBranch} too.`,
    );
    unstackable.set(issue.branch, { issue, reason: `its Pull Request ${issue.pullRequest} is already merged into ${status.base}` });
    alreadyMerged.push({ issue, into: status.base });
  }

  // The one guard against acting on an Issue twice: an Issue whose work reached the target branch is only ever
  // marked `done`, even when it is stacked on a closed Issue, and the cascade below skips it.
  const onTarget = new Set([...merged.pull, ...merged.ready].map((i) => i.path));
  // Plan the cascade from the states as read, before anything is moved.
  const stranded = await strandedByClosedIssues(closed, context, onTarget);
  const { pulled: caughtUp, failure: pullFailure } = await pullMergedIssueFiles(merged.pull, context);
  const failure = pullFailure ?? fetchFailure;
  for (const issue of merged.pull) {
    if (!caughtUp.includes(issue)) {
      unstackable.set(issue.branch, { issue, reason: `its Pull Request ${issue.pullRequest} is already merged into ${targetBranch}, though the Run could not catch up` });
      alreadyMerged.push({ issue, into: targetBranch });
    }
  }
  for (const issue of [...merged.ready, ...caughtUp]) {
    await store.transition(issue, "done");
    log(
      issue.pullRequest
        ? `Issue ${issue.id} is done: its Pull Request ${issue.pullRequest} is merged.`
        : `Issue ${issue.id} is done: ${issue.branch} is merged into ${targetBranch}.`,
    );
  }
  for (const issue of closed) {
    await store.transition(issue, "wontfix");
    await store.comment(issue, `**Pull Request closed**: this Issue's Pull Request ${issue.pullRequest} was closed without being merged, so it is wontfix.`);
    log(`Issue ${issue.id} is wontfix: its Pull Request ${issue.pullRequest} was closed without being merged.`);
  }
  for (const { issue, closedIssue } of stranded) await sendToHuman(issue, closedIssue, context);
  return { done: [...merged.ready, ...caughtUp], stranded: stranded.map((s) => s.issue), unstackable, alreadyMerged, failure };
}

/**
 * Which of `elsewhere`, Issues whose Pull Request was merged into another branch, have that work in the target branch
 * on `origin`: the Pull Request's merge commit, its head commit, or the Issue's local branch tip is an ancestor of it.
 * None, with the reason as `failure`, when `origin` can't be fetched.
 */
async function reachedTarget(
  elsewhere: readonly { issue: Issue; status: PullRequestStatus }[],
  context: IssueContext,
): Promise<{ reached: Set<Issue>; failure?: string }> {
  const { repoDir, targetBranch, log } = context;
  const reached = new Set<Issue>();
  if (elsewhere.length === 0) return { reached };
  let remoteTip: string;
  try {
    await git(repoDir, "fetch", "-q", "origin", targetBranch);
    remoteTip = await git(repoDir, "rev-parse", "FETCH_HEAD");
  } catch (error) {
    log(`Warning: could not tell whether Pull Requests merged into other branches reached ${targetBranch}: \`git fetch origin ${targetBranch}\` failed: ${gitErrorMessage(error)}`);
    return {
      reached,
      failure: `Catch-up couldn't fetch ${targetBranch}: \`git fetch origin ${targetBranch}\` failed (${firstLine(gitErrorMessage(error))}): fix access to origin, then run again.`,
    };
  }
  for (const { issue, status } of elsewhere) {
    const candidates = [status.mergeCommit, status.head, `refs/heads/${issue.branch}`].filter((c): c is string => c !== undefined);
    for (const commit of candidates) {
      if (await isAncestor(repoDir, commit, remoteTip)) {
        reached.add(issue);
        break;
      }
    }
  }
  return { reached };
}

/** Whether `commit` is in `of`'s history. False when `commit` is unknown here. */
async function isAncestor(repoDir: string, commit: string, of: string): Promise<boolean> {
  try {
    await git(repoDir, "merge-base", "--is-ancestor", commit, of);
    return true;
  } catch {
    return false;
  }
}

/** The working copy's unmerged (conflicted) files, as left by a merge, pull or stash pop that stopped on a conflict. */
async function unmergedFiles(repoDir: string): Promise<string[]> {
  const out = await git(repoDir, "diff", "--name-only", "--diff-filter=U");
  return out === "" ? [] : out.split("\n");
}

/** Statuses an Issue above a closed Issue keeps: finished, or already with the human. */
const KEPT_WHEN_BASE_CLOSED = new Set<Issue["status"]>(["done", "ready-for-human", "wontfix"]);

/** An Issue to send to `ready-for-human` because `closedIssue`, somewhere below it in the Stack, was closed. */
interface Stranded {
  issue: Issue;
  closedIssue: Issue;
}

/**
 * Finds every Issue above each closed Issue in the Stack, by following `Stacked on:` lines upward through every
 * level, and pairs it with the lowest closed Issue below it. Stops climbing at an Issue that is `done` or in
 * `onTarget`, since its work, and the work below it, reached the target branch. Leaves out the closed Issues
 * themselves, which go to `wontfix`, and Issues that keep their status.
 */
async function strandedByClosedIssues(closed: Issue[], { store }: IssueContext, onTarget: ReadonlySet<string>): Promise<Stranded[]> {
  const closedPaths = new Set(closed.map((i) => i.path));
  const above = new Map<string, Issue[]>();
  for (const closedIssue of closed) {
    const found: Issue[] = [];
    const seen = new Set([closedIssue.path]);
    let level = [closedIssue];
    while (level.length > 0) {
      const next: Issue[] = [];
      for (const base of level) {
        for (const issue of await store.stackedOn(base.branch)) {
          if (seen.has(issue.path)) continue;
          seen.add(issue.path);
          if (issue.status === "done" || onTarget.has(issue.path)) continue;
          found.push(issue);
          next.push(issue);
        }
      }
      level = next;
    }
    above.set(closedIssue.path, found);
  }
  // Everything above a closed Issue is also above any closed Issue below it, so the lowest has the most Issues above
  // it. It goes first, so each Issue names the lowest closure that stranded it.
  const lowestFirst = [...closed].sort((a, b) => above.get(b.path)!.length - above.get(a.path)!.length);
  const stranded = new Map<string, Stranded>();
  for (const closedIssue of lowestFirst) {
    for (const issue of above.get(closedIssue.path)!) {
      if (stranded.has(issue.path) || closedPaths.has(issue.path) || KEPT_WHEN_BASE_CLOSED.has(issue.status)) continue;
      stranded.set(issue.path, { issue, closedIssue });
    }
  }
  return [...stranded.values()];
}

/** Sends `issue` to `ready-for-human` with a comment naming `closedIssue`, because the base its work builds on will not be merged. */
async function sendToHuman(issue: Issue, closedIssue: Issue, { store, log }: IssueContext): Promise<void> {
  const direct = issue.stackedOn === closedIssue.branch;
  await store.transition(issue, "ready-for-human");
  await store.comment(
    issue,
    direct
      ? `**Base Issue closed**: this Issue is stacked on \`${closedIssue.branch}\`, the branch of Issue ${closedIssue.id}, whose Pull Request ${closedIssue.pullRequest} was closed without being merged. Decide what to do with this work: rebase it onto another branch and remove the \`Stacked on:\` line, or close it.`
      : `**Base Issue closed**: this Issue is stacked on \`${issue.stackedOn}\`, which is above \`${closedIssue.branch}\`, the branch of Issue ${closedIssue.id}, in the Stack. Issue ${closedIssue.id}'s Pull Request ${closedIssue.pullRequest} was closed without being merged. Decide what to do with this work: rebase it onto another branch and update or remove the \`Stacked on:\` line, or close it.`,
  );
  log(
    direct
      ? `Issue ${issue.id} is ready-for-human: it is stacked on Issue ${closedIssue.id}, whose Pull Request ${closedIssue.pullRequest} was closed without being merged.`
      : `Issue ${issue.id} is ready-for-human: it is above Issue ${closedIssue.id} in the Stack, whose Pull Request ${closedIssue.pullRequest} was closed without being merged.`,
  );
}

/** An Issue file whose local edit was discarded before the pull, kept so it can be put back. */
interface DiscardedEdit {
  path: string;
  file: string;
  content: Buffer;
  /** The file's `git ls-files -s` entry before the discard, or empty when it was not in the index. */
  indexEntry: string;
}

/**
 * Fast-forwards the target branch over the merged Pull Requests of `issues`. GitHub's merged state is the authority:
 * the merge brings in each Issue's file as the Pull Request had it, whether or not the Issue's local branch still exists
 * and whatever the working copy's copy says. A merged Stacked Issue's branch also holds the Issue files of the Issues it
 * is stacked on, so the pull brings those in too. Each such file's local edit, which would make `git pull` refuse, is
 * discarded first, but only when the pull changes that file; when the edit differs from the merged file, a note says the
 * merged file replaced it. When the target branch is not checked out, the fetch fails, a discard fails or the pull
 * fails, the files are put back as they were and a warning is logged. Returns the Issues that caught up. Other files are
 * never touched.
 */
async function pullMergedIssueFiles(issues: readonly Issue[], context: IssueContext): Promise<{ pulled: Issue[]; failure?: string }> {
  const { repoDir, targetBranch, log } = context;
  if (issues.length === 0) return { pulled: [] };
  const warn = (issue: Issue, file: string, reason: string) =>
    log(`Warning: Issue ${issue.id}'s Pull Request ${issue.pullRequest} is merged, but ${file} was left as it is and the Issue stays awaiting-merge: ${reason}`);
  const current = await git(repoDir, "branch", "--show-current");
  if (current !== targetBranch) {
    for (const issue of issues) {
      warn(issue, relative(repoDir, issue.path), `the target branch ${targetBranch} is not checked out (the working copy is on ${current || "a detached HEAD"}).`);
    }
    const on = current ? `on ${current}` : "on a detached HEAD";
    return { pulled: [], failure: `Catch-up couldn't pull ${targetBranch}: the working copy is ${on}, not ${targetBranch}: run \`git checkout ${targetBranch}\`, then run again.` };
  }
  // Only a file the pull changes has an edit it would refuse to overwrite. Any other local edit is kept, such as a
  // Base Issue already marked `done` by an earlier Run but not yet Landed, which must not fall back to `awaiting-merge`.
  let changedByPull: Set<string>;
  try {
    await git(repoDir, "fetch", "-q", "origin", targetBranch);
    changedByPull = new Set((await git(repoDir, "diff", "--name-only", "HEAD", "FETCH_HEAD")).split("\n"));
  } catch (error) {
    for (const issue of issues) {
      warn(issue, relative(repoDir, issue.path), `\`git fetch origin ${targetBranch}\` failed: ${gitErrorMessage(error)}`);
    }
    return {
      pulled: [],
      failure: `Catch-up couldn't fetch ${targetBranch}: \`git fetch origin ${targetBranch}\` failed (${firstLine(gitErrorMessage(error))}): fix access to origin, then run again.`,
    };
  }
  const discarded: DiscardedEdit[] = [];
  const pulled: Issue[] = [];
  let discardFailure: string | undefined;
  for (const issue of issues) {
    const file = relative(repoDir, issue.path);
    // Its own file and its Base Issues' files, each only when it has a local edit and the pull changes it. A file an
    // earlier Issue already discarded is skipped: the pull brings it in for both.
    const already = new Set(discarded.map((edit) => edit.path));
    const paths: string[] = [];
    for (const path of [issue.path, ...(await baseIssuePaths(issue, context))]) {
      const name = relative(repoDir, path);
      if (!already.has(path) && changedByPull.has(name) && (await git(repoDir, "status", "--porcelain", "--", name))) paths.push(path);
    }
    const edits: DiscardedEdit[] = [];
    let discarding = file;
    try {
      for (const path of paths) {
        discarding = relative(repoDir, path);
        const edit: DiscardedEdit = {
          path,
          file: discarding,
          content: await readFile(path),
          indexEntry: await git(repoDir, "ls-files", "-s", "--", discarding),
        };
        edits.push(edit);
        await git(repoDir, "checkout", "HEAD", "--", edit.file);
      }
    } catch (error) {
      for (const edit of edits) await restoreEdit(repoDir, edit);
      warn(issue, discarding, `could not discard its local edit: ${errorMessage(error)}`);
      discardFailure ??= `Catch-up couldn't discard the local edit to ${discarding} (${firstLine(errorMessage(error))}): run \`git checkout HEAD -- ${discarding}\` to drop it, then run again.`;
      continue;
    }
    discarded.push(...edits);
    pulled.push(issue);
  }
  if (pulled.length === 0) return { pulled: [], failure: discardFailure };
  try {
    await git(repoDir, "pull", "-q", "--ff-only", "origin", targetBranch);
  } catch (error) {
    for (const edit of discarded) await restoreEdit(repoDir, edit);
    for (const issue of pulled) {
      warn(issue, relative(repoDir, issue.path), `\`git pull --ff-only origin ${targetBranch}\` failed: ${gitErrorMessage(error)}`);
    }
    return { pulled: [], failure: `Catch-up couldn't pull ${targetBranch}: ${whyPullFailed(gitErrorMessage(error), targetBranch)}` };
  }
  for (const edit of discarded) {
    const merged = await readOptional(edit.path);
    if (merged !== edit.content.toString()) {
      log(`Note: the local edit to ${edit.file} differed from the file the merge brought in, which replaced it.`);
    }
  }
  return { pulled, failure: discardFailure };
}

/** Why `git pull --ff-only origin <targetBranch>` failed, from its stderr, and the command that fixes it. */
function whyPullFailed(stderr: string, targetBranch: string): string {
  const files = (heading: RegExp) => {
    const lines = stderr.split("\n");
    const start = lines.findIndex((line) => heading.test(line));
    if (start === -1) return undefined;
    const names: string[] = [];
    for (const line of lines.slice(start + 1)) {
      if (!/^\s/.test(line) || line.trim() === "") break;
      names.push(line.trim());
    }
    return names.join(", ");
  };
  const changed = files(/local changes to the following files would be overwritten/);
  if (changed !== undefined) {
    return `the working copy has local changes to ${changed}: run \`git stash\`, run again, then \`git stash pop\`.`;
  }
  const untracked = files(/untracked working tree files would be (overwritten|removed)/);
  if (untracked !== undefined) {
    return `the working copy has untracked files the pull would overwrite, ${untracked}: run \`git stash -u\`, run again, then \`git stash pop\`.`;
  }
  if (/fast-forward/i.test(stderr)) {
    return `local ${targetBranch} has commits that origin's ${targetBranch} doesn't, so it can't fast-forward: run \`git pull --rebase origin ${targetBranch}\`, then run again.`;
  }
  return `\`git pull --ff-only origin ${targetBranch}\` failed (${firstLine(stderr)}): fix that, then run again.`;
}

function firstLine(text: string): string {
  return text.split("\n").find((line) => line.trim() !== "")?.trim() ?? text;
}

/** The files of the Issues `issue` is stacked on, following each `Stacked on:` line down the chain. */
async function baseIssuePaths(issue: Issue, { store }: IssueContext): Promise<string[]> {
  const paths: string[] = [];
  const seen = new Set([issue.path]);
  for (let branch = issue.stackedOn; branch; ) {
    const baseIssue = await store.byBranch(branch);
    if (!baseIssue || seen.has(baseIssue.path)) break;
    seen.add(baseIssue.path);
    paths.push(baseIssue.path);
    branch = baseIssue.stackedOn;
  }
  return paths;
}

async function restoreEdit(repoDir: string, { path, content, indexEntry, file }: DiscardedEdit): Promise<void> {
  await writeFile(path, content);
  const entry = /^(\d+) ([0-9a-f]+) \d+\t/.exec(indexEntry);
  if (entry) await git(repoDir, "update-index", "--cacheinfo", `${entry[1]},${entry[2]},${file}`);
}

/** Git's stderr when it has one, else the error's message. */
function gitErrorMessage(error: unknown): string {
  const stderr = (error as { stderr?: unknown }).stderr;
  return typeof stderr === "string" && stderr.trim() !== "" ? stderr.trim() : errorMessage(error);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function isMerged(repoDir: string, branch: string, target: string): Promise<boolean> {
  try {
    await git(repoDir, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
    await git(repoDir, "merge-base", "--is-ancestor", branch, target);
    return true;
  } catch (error) {
    // Exit code 1: the branch is missing, or not reachable from the target. Anything else is a real failure.
    if ((error as { code?: unknown }).code === 1) return false;
    throw error;
  }
}

/**
 * Whether the Base Issue whose branch is `base` has its work on the target branch: it is `done`, or its Pull Request
 * is merged into the target branch, or, without a Pull Request, its branch is. A state that can't be read counts as
 * unmerged.
 */
async function isBaseIssueMerged(base: string, { store, publisher, repoDir, targetBranch }: IssueContext): Promise<boolean> {
  const baseIssue = await store.byBranch(base);
  if (!baseIssue) return false;
  if (baseIssue.status === "done") return true;
  if (!baseIssue.pullRequest) return isMerged(repoDir, base, targetBranch);
  try {
    const status = await publisher.state(baseIssue.pullRequest);
    return status.state === "MERGED" && status.base === targetBranch;
  } catch {
    return false;
  }
}

/**
 * Checks a `ready-for-agent` Issue's recorded Base Issue against the top of the Stack before it starts. Returns the
 * Issue to start, or the result of sending it to `ready-for-human`.
 *
 * - Its Base Issue is still the top, it has no `Stacked on:` line, or it is paused: it starts as it is.
 * - Its Base Issue is merged into the target branch and nothing else is awaiting merge: the target branch is the top,
 *   so the `Stacked on:` line is removed, with a comment saying why, and it starts from the target branch.
 * - Otherwise its base is no longer the top, and starting it there would make a second branch on that base and split
 *   the Stack, so it goes to `ready-for-human`.
 */
async function checkRecordedBase(issue: Issue, base: string, options: IssueContext): Promise<{ start: Issue } | { result: IssueResult }> {
  const { currentTop } = issue;
  const { store, log, targetBranch } = options;
  if (currentTop === undefined || issue.stackedOn === undefined) return { start: issue };
  const top = currentTop?.branch ?? targetBranch;
  if (base === top) return { start: issue };
  const recorded = await store.byBranch(base);
  const merged = await isBaseIssueMerged(base, options);
  const recordedText = recorded ? `Issue ${recorded.id}'s branch \`${base}\`` : `\`${base}\``;
  if (merged && currentTop === null) {
    await store.clearStackedOn(issue);
    await store.comment(
      issue,
      `**Base Issue merged**: this Issue was stacked on ${recordedText}, whose work is now on the target branch \`${targetBranch}\`, and nothing is awaiting merge. The Run removed the \`Stacked on:\` line and started it from \`${targetBranch}\`.`,
    );
    log(`Issue ${issue.id} was stacked on ${base}, which is merged into ${targetBranch}, so the Run removed its Stacked on: line and starts it from ${targetBranch}.`);
    const restacked = await store.byBranch(issue.branch);
    if (!restacked) throw new Error(`Issue ${issue.id}'s file is gone: ${issue.path}`);
    return { start: restacked };
  }
  const topText = currentTop
    ? `the top of the Stack is now Issue ${currentTop.id} (\`${top}\`${currentTop.pullRequest ? `, ${currentTop.pullRequest}` : ""})`
    : `nothing is awaiting merge, so the top of the Stack is now the target branch \`${top}\``;
  const mergedText = merged ? `, whose work is already on the target branch \`${targetBranch}\`` : "";
  const rebase = currentTop
    ? `rebase \`${issue.branch}\` onto \`${top}\` and change the \`Stacked on:\` line to \`${top}\``
    : `rebase \`${issue.branch}\` onto \`${top}\` and remove the \`Stacked on:\` line`;
  const restart = `delete \`${issue.branch}\` and remove the \`Stacked on:\` line`;
  await store.comment(
    issue,
    `**Base Issue is no longer the top**: this Issue is stacked on ${recordedText}${mergedText}, but ${topText}. Starting it on its recorded Base Issue would split the Stack in two, so the Run did not start it. Either ${rebase}, then set it back to ready-for-agent; or ${restart}, then set it back to ready-for-agent so it restarts on the top of the Stack.`,
  );
  await store.transition(issue, "ready-for-human");
  log(`Issue ${issue.id} is stacked on ${base}, but the top of the Stack is now ${top}, so it goes to ready-for-human.`);
  const nextStep = `${rebase}, or ${restart}; then set \`ready-for-agent\``;
  return { result: { outcome: "base-moved", issue, branch: issue.branch, base, top, nextStep, usage: {} } };
}

async function runIssue(picked: Issue, options: IssueContext): Promise<IssueResult> {
  const { repoDir, log, store, config } = options;
  const checked = await checkRecordedBase(picked, baseOf(picked, options.targetBranch), options);
  if ("result" in checked) return checked.result;
  const issue = checked.start;
  const { branch } = issue;
  // The branch this Issue's work is measured from and published against: its Base Issue's, for a Stacked Issue.
  const base = baseOf(issue, options.targetBranch);
  if (base !== options.targetBranch && !(await branchExists(repoDir, base))) {
    // The recorded base is what the work is built on: never silently rebuild it on the target branch.
    await store.comment(
      issue,
      `**Stacked on a missing branch**: this Issue is stacked on \`${base}\`, which no longer exists locally, so the Run did not ${issue.status === "paused" ? "resume" : "start"} it. Restore the branch, or remove the \`Stacked on:\` line to base it on ${options.targetBranch}.`,
    );
    await store.transition(issue, "ready-for-human");
    log(`Issue ${issue.id} is stacked on ${base}, which no longer exists locally, so it goes to ready-for-human.`);
    return { outcome: "base-missing", issue, branch, base, usage: {} };
  }
  const resume = issue.paused;
  const stacked = base !== options.targetBranch ? ` stacked on ${base}` : "";
  if (resume) log(`Resuming Issue ${issue.id} in the ${STAGE_NAMES[resume.stage]} on ${branch}${stacked}`);
  else if (issue.status === "paused") log(`Issue ${issue.id} is paused but its pause record is unreadable; starting it fresh on ${branch}${stacked}`);
  else log(`Starting Issue ${issue.id} on ${branch}${stacked}`);
  if (issue.stackOn !== undefined) await store.recordStackedOn(issue, issue.stackOn);
  await store.transition(issue, "in-progress");
  await ensureBranch(repoDir, branch, base);

  const { effort } = config;
  const model = issue.model ?? config.model;
  const usage: IssueUsage = {};

  const done = resume ? undefined : await finishedWork(repoDir, branch, base);
  // Only a new start of the named Issue: a paused one is resumed in the stage it stopped in.
  const again = done !== undefined && options.reimplement === true && options.issue !== undefined && picked.status === "ready-for-agent";
  if (done && again) {
    const note = `${branch} already has ${done} ahead of ${base}, and the Run was started with --reimplement, so the Implementer runs again on top of them, before the Review Session and the Gate.`;
    // Caught up first, so that a conflict never leaves a comment saying the Implementer ran.
    const conflicted = await catchUpWithBase(issue, base, usage, options, { beforeImplementer: true });
    if (conflicted) return conflicted;
    await store.comment(issue, `**Implementer ran again**: ${note}`);
    log(`Issue ${issue.id}: ${note}`);
  } else if (done) {
    const note = `${branch} already has ${done} ahead of ${base}, so the Run skips the Implementer and goes straight to the Review Session and the Gate.`;
    await store.comment(issue, `**Implementer skipped**: ${note}`);
    log(`Issue ${issue.id}: ${note}`);
    const conflicted = await catchUpWithBase(issue, base, usage, options);
    if (conflicted) return conflicted;
  }
  if (again || (!done && resume?.stage !== "review-session")) {
    const implemented = await implement(issue, options, { model, effort, base, resumeSession: resume?.sessionId, earlierAttempt: again });
    usage.implementer = implemented.usage;
    if (implemented.kind === "limit-reached") return pauseAtLimit(issue, { stage: "implementer", sessionId: implemented.sessionId }, usage, options);
  }

  const reviewSessionToResume = resume?.stage === "review-session" ? resume.sessionId : undefined;
  const reviewed = await callAgent(issue, options, {
    stage: "review-session",
    prompt: reviewSessionToResume
      ? buildResumePrompt("review-session")
      : buildReviewPrompt(issue, {
          branch,
          commits: await git(repoDir, "log", "--format=%h %s", `${base}..${branch}`),
          diff: await git(repoDir, "diff", `${base}...${branch}`),
          // Loaded only here: the Implementer never pays for Coding Standards.
          standards: await loadCodingStandards(repoDir),
          gate: config.gate,
          glossary: await readOptional(join(repoDir, "GLOSSARY.md")),
          sandbox: config.sandbox,
        }),
    model,
    effort,
    branch,
    maxIterations: config.maxIterations.reviewSession,
    resumeSession: reviewSessionToResume,
  });
  usage["review-session"] = reviewed.usage;
  if (reviewed.kind === "limit-reached") return pauseAtLimit(issue, { stage: "review-session", sessionId: reviewed.sessionId }, usage, options);
  // Every outcome, including a failed review, keeps its cost history with the Issue.
  await store.comment(issue, formatUsage(usage));
  const { review } = reviewed;
  if (!review) {
    // No structured Findings is a failed review, not a clean one; the Gate must not run on it. Later Issues don't
    // build on a review, so the Run goes on.
    await store.comment(
      issue,
      `**Review Session failed**: the Review Session on \`${branch}\` ended without a valid fenced \`json\` block of Findings in any of its replies, so the Run can't tell whether the change is right. The Gate did not run and no Pull Request was opened. Review the branch yourself, or set this Issue back to ready-for-agent to run a fresh Review Session; the branch's commits are kept, so if it has any, the Implementer is skipped.`,
    );
    await store.transition(issue, "ready-for-human");
    log(`Issue ${issue.id}: the Review Session on ${branch} returned no valid Findings, so the Gate did not run and the Issue goes to ready-for-human.`);
    return { outcome: "review-failed", issue, branch, usage };
  }
  const report = findingsForHuman(review.findings);
  if (report) await store.comment(issue, report);

  if (review.specDisagreements.length > 0) {
    // The Spec is the human's decision: log the disagreement, never act on it.
    const disagreements = bullets("Review Session: Spec disagreement (not acted on)", review.specDisagreements);
    await store.comment(issue, disagreements);
    await store.transition(issue, "needs-info");
    log(summary(`Issue ${issue.id} needs info.`, branch, "not run", [disagreements, report]));
    return { outcome: "spec-disagreement", issue, branch, review, usage };
  }

  const unfixedCritical = review.findings.filter(isUnfixedCritical);
  if (unfixedCritical.length > 0) {
    // Only Non-critical Findings may be left for the human, so the Issue cannot reach awaiting-merge.
    // The unfixed Critical Findings are already in the Findings comment above.
    await store.transition(issue, "ready-for-human");
    log(summary(`Issue ${issue.id} has Critical Findings the Review Session did not fix.`, branch, "not run, because Critical Findings are unfixed", [report]));
    return { outcome: "critical-unfixed", issue, branch, unfixedCritical, review, usage };
  }

  const gate = await withWorktree(repoDir, branch, (dir) => runGate(config.gate, dir));
  const gateLog = await writeIssueGateLog(repoDir, issue, gate);
  if (!gate.passed) {
    // The branch is left as it is so the human can take over with full context.
    await store.comment(issue, `**Gate failed** (log: \`${gateLog}\`)\n\n${fenced(gate.output.trim())}`);
    await store.transition(issue, "ready-for-human");
    log(`Gate failed on ${branch}:\n${gate.output}`);
    log(summary(`Issue ${issue.id} did not pass the Gate.`, branch, `failed (log: ${gateLog})`, [report]));
    return { outcome: "gate-failed", issue, branch, gate, review, usage };
  }

  await store.comment(issue, `**Gate passed**: every command exited 0 (log: \`${gateLog}\`).`);
  if (!config.pullRequest) {
    await store.transition(issue, "awaiting-merge");
    log(summary(`Issue ${issue.id} is awaiting merge.`, branch, `passed (log: ${gateLog})`, [report]));
    return { outcome: "awaiting-merge", issue, branch, review, usage };
  }

  const written = await writeBody(issue, base, review.findings, gate.output, usage, options);
  const stackedOn = await baseIssueOf(base, options);
  const bodyInput: PullRequestBodyInput = { gateOutput: gate.output, findings: review.findings, usage, stackedOn };
  const body = written.body !== undefined ? buildWrittenPullRequestBody(written.body, bodyInput) : buildPullRequestBody(bodyInput, written.note);
  // A reused branch was already merged with its base before the Review Session; the base hasn't moved since.
  const pullRequest = await publishPullRequest(issue, base, body, stackedOn, options, { baseMerged: done !== undefined });
  // Even when publishing failed, the work passed the Gate and waits for the human: the branch is still there.
  await store.transition(issue, "awaiting-merge");
  const published = pullRequest.published
    ? [`Pull Request: ${pullRequest.url}`, ...(pullRequest.error ? [`Warning: ${pullRequest.error}`] : [])].join("\n")
    : `Could not publish the Pull Request: ${pullRequest.error}`;
  const bodyNote = written.result.written ? undefined : written.note;
  log(summary(`Issue ${issue.id} is awaiting merge.`, branch, `passed (log: ${gateLog})`, [published, bodyNote, report]));
  return { outcome: "awaiting-merge", issue, branch, review, usage, pullRequest, bodyWriter: written.result };
}

/**
 * Runs the Implementer one iteration at a time, up to `maxIterations.implementer`, and stops as soon as an iteration
 * reports it printed the completion signal. Each further iteration is a fresh session with the same prompt. A resumed
 * session gets exactly one iteration. The usage is the sum over every iteration, or unknown when any went unreported.
 */
async function implement(
  issue: Issue,
  options: IssueContext,
  { model, effort, base, resumeSession, earlierAttempt }: { model: string; effort: Effort; base: string; resumeSession?: string; earlierAttempt?: boolean },
): Promise<AgentResult> {
  const { repoDir, config, log } = options;
  const prompt = buildImplementerPrompt(issue, await readOptional(join(repoDir, "GLOSSARY.md")), config.gate, config.sandbox, { earlierAttempt });
  const iterations = resumeSession ? 1 : config.maxIterations.implementer;
  const usages: (TokenUsage | undefined)[] = [];
  const total = () => (usages.every((u) => u !== undefined) ? sumUsage(usages as TokenUsage[]) : undefined);
  for (let i = 1; ; i++) {
    const result = await callAgent(issue, options, {
      stage: "implementer",
      prompt: i === 1 && resumeSession ? buildResumePrompt("implementer") : prompt,
      model,
      effort,
      branch: issue.branch,
      maxIterations: 1,
      resumeSession: i === 1 ? resumeSession : undefined,
    });
    usages.push(result.usage);
    if (result.kind === "limit-reached") return { ...result, usage: total() };
    if (result.finished || i >= iterations) {
      if (!result.finished) log(`Issue ${issue.id}: the Implementer did not print the completion signal in ${i} iteration(s); going on to the Review Session.`);
      return { ...result, usage: total() };
    }
    log(`Issue ${issue.id}: the Implementer did not print the completion signal; starting iteration ${i + 1} of ${iterations} on ${issue.branch} (based on ${base}).`);
  }
}

/**
 * How many commits `branch` already has ahead of `base`, as "N commit(s)", when a fresh start finds finished work
 * there, as when an Issue whose Implementer already ran is picked again. Undefined when there are none, or when the
 * tip is the Run's own work-in-progress commit for an Implementer that failed or paused, whose work is unfinished.
 */
async function finishedWork(repoDir: string, branch: string, base: string): Promise<string | undefined> {
  const ahead = Number(await git(repoDir, "rev-list", "--count", `${base}..${branch}`));
  if (ahead === 0) return undefined;
  const tip = await git(repoDir, "log", "-1", "--format=%s", branch);
  if (UNFINISHED_IMPLEMENTER.test(tip)) return undefined;
  return ahead === 1 ? "1 commit" : `${ahead} commits`;
}

/** The subject of the commit `commitWorkInProgress` makes when the Implementer fails or pauses. */
const UNFINISHED_IMPLEMENTER = /^WIP: (Implementer failed|paused .* in the Implementer) \(sandcastle-pro\)$/;

/** The Base Issue whose branch is `base`, for a Stacked Issue; undefined when `base` is the target branch. */
async function baseIssueOf(base: string, { targetBranch, store }: IssueContext): Promise<StackedOnBaseIssue | undefined> {
  if (base === targetBranch) return undefined;
  const baseIssue = await store.byBranch(base);
  return { id: baseIssue?.id, branch: base, pullRequest: baseIssue?.pullRequest, targetBranch };
}

/**
 * Calls the body writer once, adding its usage to `usage` and commenting it on the Issue. It never pauses the Issue:
 * when it hits the usage limit, throws, or returns no body, the result says why, for the deterministic body to note.
 * Whatever it did to the branch is undone, because the Gate passed on the branch as it was.
 */
async function writeBody(
  issue: Issue,
  base: string,
  findings: readonly Finding[],
  gateOutput: string,
  usage: IssueUsage,
  { repoDir, agent, config, store, log }: IssueContext,
): Promise<{ body?: string; result: BodyWriterResult; note?: string }> {
  const { branch } = issue;
  const tip = await git(repoDir, "rev-parse", branch);
  let outcome: AgentResult | { kind: "failed"; error: string };
  try {
    outcome = await agent.run({
      stage: "body-writer",
      prompt: buildBodyWriterPrompt(issue, {
        branch,
        commits: await git(repoDir, "log", "--format=%h %s", `${base}..${branch}`),
        diff: await git(repoDir, "diff", `${base}...${branch}`),
        findings,
        gateOutput: truncateStart(gateOutput.trim()),
      }),
      model: config.bodyWriter.model,
      effort: config.bodyWriter.effort,
      branch,
      maxIterations: 1,
    });
  } catch (error) {
    outcome = { kind: "failed", error: errorMessage(error) };
  }
  await restoreBranch(repoDir, branch, tip, issue, store, log);

  if (outcome.kind !== "failed") {
    usage["body-writer"] = outcome.usage;
    await store.comment(issue, formatUsage({ "body-writer": outcome.usage }));
  }
  if (outcome.kind === "completed" && outcome.body !== undefined && outcome.body.trim() !== "") {
    return { body: outcome.body, result: { written: true } };
  }
  const reason =
    outcome.kind === "limit-reached"
      ? "it hit the usage limit"
      : outcome.kind === "failed"
        ? `it failed: ${outcome.error}`
        : "it returned no body";
  const note = `The body writer did not write this body, because ${reason}. This is the plain body the host builds.`;
  await store.comment(issue, `**Body writer**: ${note}`);
  return { result: { written: false, reason, limitReached: outcome.kind === "limit-reached" }, note };
}

/**
 * Puts `branch` back at `tip`, discarding any worktree Sandcastle preserved for it, in case the body writer
 * committed or left changes despite being told not to. Logged and commented when there was something to undo.
 */
async function restoreBranch(
  repoDir: string,
  branch: string,
  tip: string,
  issue: Issue,
  store: IssueStore,
  log: (line: string) => void,
): Promise<void> {
  for (const dir of await preservedWorktrees(repoDir, branch)) await git(repoDir, "worktree", "remove", "--force", dir);
  if ((await git(repoDir, "rev-parse", branch)) === tip) return;
  await git(repoDir, "update-ref", `refs/heads/${branch}`, tip);
  const warning = `The body writer changed ${branch}; it was put back to ${tip.slice(0, 7)}, the commit that passed the Gate.`;
  log(`Warning: ${warning}`);
  await store.comment(issue, `**Warning**: ${warning}`);
}

/**
 * Merges the Issue file, with its Run comments, onto the Issue's branch, pushes the branch and opens its Pull
 * Request against `base`: the target branch, or the Base Issue's branch for a Stacked Issue. Once it is open, the URL is recorded, the Issue moves to `awaiting-merge`,
 * and the Issue file is merged onto the branch and pushed again, so the working copy's file matches the branch
 * tip. When publishing fails, the branch is put back as it was, so the Issue-file commit never lingers on it. The
 * host does all this, never the sandbox. A failure is commented on the Issue and returned rather than thrown, so
 * the Run carries on. `baseMerged` says `catchUpWithBase` already tried merging `base` in, so it is not tried again.
 */
async function publishPullRequest(
  issue: Issue,
  base: string,
  body: string,
  stackedOn: StackedOnBaseIssue | undefined,
  options: IssueContext,
  { baseMerged }: { baseMerged: boolean },
): Promise<PublishResult> {
  const { store, publisher, repoDir, log } = options;
  const commitMessage = `Record Issue ${issue.id}'s Run comments`;
  const file = relative(repoDir, issue.path);
  const tip = await git(repoDir, "rev-parse", issue.branch);
  let url: string;
  let merged: string;
  try {
    if (!baseMerged) await mergeBaseIntoBranch(repoDir, issue, base, file, store);
    merged = await commitIssueFile(repoDir, issue, (await showFile(repoDir, base, file)) ?? "", commitMessage);
    ({ url } = await publisher.publish({
      branch: issue.branch,
      base,
      title: `Issue ${issue.id}: ${issue.title}`,
      body,
    }));
  } catch (error) {
    const message = errorMessage(error);
    await git(repoDir, "update-ref", `refs/heads/${issue.branch}`, tip);
    await store.comment(issue, `**Could not publish the Pull Request**\n\n${fenced(message.trim())}`);
    return { published: false, error: message };
  }
  try {
    await writeFile(issue.path, merged);
    await store.recordPullRequest(issue, url);
    const stackedOnNote = stackedOn === undefined ? "" : `\n\n${stackedOnText(stackedOn)}`;
    await store.comment(issue, `**Pull Request opened**: ${url}${stackedOnNote}`);
    await store.transition(issue, "awaiting-merge");
    await writeFile(issue.path, await commitIssueFile(repoDir, issue, merged, commitMessage));
    await publisher.push(issue.branch);
    return { published: true, url };
  } catch (error) {
    // The Pull Request exists: say so, so the human never opens a second one.
    const message = `The Pull Request was opened at ${url}, but recording it on the Issue and its branch failed: ${errorMessage(error)}`;
    try {
      await store.comment(issue, `**Warning**: ${message}`);
    } catch (commentError) {
      // The Run summary still carries the message; say why the Issue file does not.
      log(`Warning: could not comment on Issue ${issue.id}: ${errorMessage(commentError)}`);
    }
    return { published: true, url, error: message };
  }
}

/**
 * Merges `base` into the Issue's branch when `base` changed the Issue file since the branch was cut from it, as when
 * the human commits a retried Issue's file on the target branch. Without it, the Issue-file commit `commitIssueFile`
 * makes would conflict with `base`'s copy in the Pull Request. See `tryMergeBase` for how a conflict is handled; when
 * the merge doesn't happen, the branch is left as it was and the Issue says why.
 */
async function mergeBaseIntoBranch(repoDir: string, issue: Issue, base: string, file: string, store: IssueStore): Promise<void> {
  const { branch } = issue;
  const baseCopy = await showFile(repoDir, base, file);
  if (baseCopy === undefined) return;
  const forkPoint = await git(repoDir, "merge-base", branch, base);
  if (forkPoint === (await git(repoDir, "rev-parse", base))) return;
  if ((await showFile(repoDir, forkPoint, file)) === baseCopy) return;
  const failed = await tryMergeBase(repoDir, branch, base, file);
  if (failed === undefined) return;
  await store.comment(issue, didNotMergeComment(base, branch, file, failed.problem));
}

/** Why `tryMergeBase` left the branch as it was, and the files that conflicted, if any. */
interface BaseMergeFailure {
  problem: string;
  /** The conflicting files; empty when the merge failed for another reason. */
  conflicts: string[];
  /** The only conflict was in the Issue file, which could not be resolved with `mergeIssueFile`. */
  issueFileOnly: boolean;
}

function didNotMergeComment(base: string, branch: string, file: string, problem: string): string {
  return `**Did not merge ${base} into ${branch}**: ${base} changed \`${file}\` since the branch was cut, but ${problem}. The Pull Request may conflict in \`${file}\`.`;
}

/**
 * Merges `base` into `branch` with a merge commit, in a worktree of its own. A conflict in the Issue file `file` alone
 * is resolved with `mergeIssueFile`: the branch's copy, with `base`'s header lines and the comments `base` added, as long
 * as that is all `base` changed in it (see `onlyHeaderLinesAndComments`). A conflict anywhere else, or a merge that fails
 * for another reason, is aborted, leaving the branch as it was, and returned. Undefined when the merge was made.
 */
async function tryMergeBase(repoDir: string, branch: string, base: string, file: string): Promise<BaseMergeFailure | undefined> {
  const baseCopy = await showFile(repoDir, base, file);
  const forkCopy = await showFile(repoDir, await git(repoDir, "merge-base", branch, base), file);
  const message = `Merge ${base} into ${branch}`;
  return withWorktree(repoDir, branch, async (dir): Promise<BaseMergeFailure | undefined> => {
    try {
      await git(dir, "merge", "-q", "--no-ff", "--no-verify", "-m", message, base);
      return undefined;
    } catch (error) {
      const conflicted = (await git(dir, "diff", "--name-only", "--diff-filter=U")).split("\n").filter((f) => f !== "");
      const branchCopy = await showFile(dir, "HEAD", file);
      if (conflicted.length === 1 && conflicted[0] === file && branchCopy !== undefined && baseCopy !== undefined) {
        try {
          if (!onlyHeaderLinesAndComments(forkCopy ?? "", baseCopy)) {
            throw new Error(`${base} edited it beyond its \`Status:\`, \`Pull Request:\` and \`Stacked on:\` lines and its comments`);
          }
          await writeFile(join(dir, file), mergeIssueFile(branchCopy, baseCopy, forkCopy ?? ""));
          await git(dir, "add", "--", file);
          await git(dir, "commit", "-q", "--no-verify", "--no-edit");
          return undefined;
        } catch (resolveError) {
          await git(dir, "merge", "--abort");
          return { problem: `its copy of ${file} could not be merged: ${errorMessage(resolveError)}`, conflicts: [file], issueFileOnly: true };
        }
      }
      if (conflicted.length > 0) {
        await git(dir, "merge", "--abort");
        return { problem: `merging it conflicts in ${conflicted.map((f) => `\`${f}\``).join(", ")}`, conflicts: conflicted, issueFileOnly: false };
      }
      await git(dir, "merge", "--abort").catch(() => undefined);
      return { problem: `the merge failed: ${errorMessage(error)}`, conflicts: [], issueFileOnly: false };
    }
  });
}

/**
 * Brings a reused branch up to date with `base` before the Review Session and the Gate, so they check what the Pull
 * Request will merge. Does nothing when the branch already has every commit of `base`. Otherwise merges `base` in with
 * a merge commit (see `tryMergeBase`). A conflict in the Issue file alone that can't be resolved is commented, as at
 * publishing, and the Issue goes on. Any other conflict, or a failed merge, leaves the branch as it was and sends the
 * Issue to `ready-for-human`, returning its result.
 */
async function catchUpWithBase(
  issue: Issue,
  base: string,
  usage: IssueUsage,
  options: IssueContext,
  { beforeImplementer = false }: { beforeImplementer?: boolean } = {},
): Promise<IssueResult | undefined> {
  const { repoDir, store, log } = options;
  const stages = beforeImplementer ? "the Implementer, the Review Session and the Gate" : "the Review Session and the Gate";
  const notRun = beforeImplementer ? "the Implementer, the Review Session or the Gate" : "the Review Session or the Gate";
  const { branch } = issue;
  const behind = Number(await git(repoDir, "rev-list", "--count", `${branch}..${base}`));
  if (behind === 0) return undefined;
  const file = relative(repoDir, issue.path);
  const commits = behind === 1 ? "1 commit" : `${behind} commits`;
  const failed = await tryMergeBase(repoDir, branch, base, file);
  if (failed === undefined) {
    const note = `${base} has ${commits} that ${branch} doesn't, so the Run merged ${base} into ${branch} before ${stages}.`;
    await store.comment(issue, `**Merged ${base} into ${branch}**: ${note}`);
    log(`Issue ${issue.id}: ${note}`);
    return undefined;
  }
  if (failed.issueFileOnly) {
    await store.comment(issue, didNotMergeComment(base, branch, file, failed.problem));
    log(`Issue ${issue.id}: did not merge ${base} into ${branch}: ${failed.problem}.`);
    return undefined;
  }
  const files = failed.conflicts.map((f) => `\`${f}\``).join(", ");
  const why = failed.conflicts.length > 0 ? `merging it conflicts in ${files}` : failed.problem;
  const nextStep = `merge \`${base}\` into \`${branch}\`, resolve the conflicts, then set \`ready-for-agent\``;
  await store.comment(
    issue,
    `**Could not merge ${base} into ${branch}**: ${base} has ${commits} that ${branch} doesn't, but ${why}. The branch is left as it was, and the Run did not run ${notRun}, or open a Pull Request. Merge \`${base}\` into \`${branch}\`, resolve the conflicts, then set this Issue back to ready-for-agent.`,
  );
  await store.transition(issue, "ready-for-human");
  log(`Issue ${issue.id}: ${branch} is behind ${base}, and ${why}, so it goes to ready-for-human.`);
  return { outcome: "base-conflict", issue, branch, base, conflicts: failed.conflicts, nextStep, usage };
}

/**
 * Whether `edited` differs from `original` only in what `mergeIssueFile` carries over: the `Status:`, `Pull Request:`
 * and `Stacked on:` lines and comments added at the end. Only then does resolving a conflict with `mergeIssueFile`
 * keep every edit; any other edit, such as the human rewriting the Issue's text, would be reverted by the Pull Request.
 * Blank lines and trailing spaces are ignored, since `mergeIssueFile` may lay out the comments differently.
 */
function onlyHeaderLinesAndComments(original: string, edited: string): boolean {
  let carried: string;
  try {
    carried = mergeIssueFile(original, edited, original);
  } catch {
    return false; // `edited` changed `original`'s comments rather than adding to them.
  }
  const contentLines = (text: string): string => text.split("\n").map((line) => line.trimEnd()).filter((line) => line !== "").join("\n");
  return contentLines(carried) === contentLines(edited);
}

/**
 * Merges the working copy's Issue file into the copy at the tip of its branch (see `mergeIssueFile`), never
 * overwriting the branch's copy, and commits the result there when it changed. `base` is the file both last
 * agreed on. Returns the merged file, for the caller to write back to the working copy.
 */
async function commitIssueFile(repoDir: string, issue: Issue, base: string, message: string): Promise<string> {
  const file = relative(repoDir, issue.path);
  const working = await readFile(issue.path, "utf8");
  const branchCopy = await showFile(repoDir, issue.branch, file);
  const merged = branchCopy === undefined ? working : mergeIssueFile(branchCopy, working, base);
  await withWorktree(repoDir, issue.branch, async (dir) => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), merged);
    await git(dir, "add", "--", file);
    if (await git(dir, "status", "--porcelain", "--", file)) await git(dir, "commit", "-q", "--no-verify", "-m", message);
  });
  return merged;
}

/** `file` as committed at `ref`, or undefined when it is not there. */
async function showFile(repoDir: string, ref: string, file: string): Promise<string | undefined> {
  try {
    await git(repoDir, "rev-parse", "--verify", "--quiet", `${ref}:${file}`);
  } catch {
    return undefined;
  }
  return (await exec("git", ["show", `${ref}:${file}`], { cwd: repoDir, maxBuffer: 64 * 1024 * 1024 })).stdout;
}

/**
 * Calls the Agent. When the call throws, the Issue is not left `in-progress`: its work in progress is
 * committed, then it is paused if the session can be resumed, or else goes back to `ready-for-agent`
 * with an empty branch deleted. The error is then rethrown, ending the Run.
 */
async function callAgent(issue: Issue, options: IssueContext, call: AgentCall & { stage: PausableStage }): Promise<AgentResult> {
  try {
    return await options.agent.run(call);
  } catch (error) {
    try {
      await recoverFromFailure(issue, call.stage, error, options);
    } catch (recoveryError) {
      options.log(`Could not restore Issue ${issue.id} after the failure: ${String(recoveryError)}`);
    }
    throw error;
  }
}

async function recoverFromFailure(issue: Issue, stage: PausableStage, error: unknown, options: IssueContext): Promise<void> {
  const { repoDir, store, log, targetBranch } = options;
  const { branch } = issue;
  const stageName = STAGE_NAMES[stage];
  const sessionId = error instanceof AgentCallError ? error.sessionId : undefined;
  if (sessionId) {
    await pauseIssue(issue, { stage, sessionId }, "after a failure", undefined, options);
    log(`Issue ${issue.id} is paused: the ${stageName} failed and the next Run resumes its session.`);
    return;
  }
  const wip = `WIP: ${stageName} failed (sandcastle-pro)`;
  await commitWorkInProgress(repoDir, branch, wip);
  if (stage === "implementer" && !(error instanceof AgentCallError && error.finished)) await markUnfinished(repoDir, branch, baseOf(issue, targetBranch), wip);
  await store.transition(issue, "ready-for-agent");
  const deleted = await deleteBranchIfEmpty(repoDir, branch, baseOf(issue, targetBranch));
  log(`Issue ${issue.id} is back to ready-for-agent: the ${stageName} failed.${deleted ? ` Deleted the empty ${branch}.` : ""}`);
}

/**
 * Makes sure a failed Implementer's branch ends in its work-in-progress commit, adding an empty one when the Implementer
 * had committed everything, so the next Run doesn't take the committed work for finished and skip the Implementer.
 */
async function markUnfinished(repoDir: string, branch: string, base: string, message: string): Promise<void> {
  if (!(await git(repoDir, "branch", "--list", branch))) return;
  if ((await git(repoDir, "rev-list", "--count", `${base}..${branch}`)) === "0") return;
  if (UNFINISHED_IMPLEMENTER.test(await git(repoDir, "log", "-1", "--format=%s", branch))) return;
  const commit = await git(repoDir, "commit-tree", `${branch}^{tree}`, "-p", branch, "-m", message);
  await git(repoDir, "update-ref", `refs/heads/${branch}`, commit);
}

/** Pauses the Issue at the usage limit, so the next Run continues the session. */
async function pauseAtLimit(issue: Issue, pausedAt: PausedAt, usage: IssueUsage, options: IssueContext): Promise<IssueResult> {
  const { branch } = issue;
  await pauseIssue(issue, pausedAt, "at the usage limit", formatUsage(usage), options);
  options.log(
    `Issue ${issue.id} is paused at the usage limit in the ${STAGE_NAMES[pausedAt.stage]}. Branch: ${branch}. Run again once the usage window resets to resume it.`,
  );
  return { outcome: "paused", issue, branch, pausedAt, usage };
}

/** Commits the work in progress, marks the Issue `paused` with its session and stage, and says why in a comment. */
async function pauseIssue(
  issue: Issue,
  pausedAt: PausedAt,
  reason: string,
  details: string | undefined,
  { repoDir, store }: IssueContext,
): Promise<void> {
  const stageName = STAGE_NAMES[pausedAt.stage];
  await commitWorkInProgress(repoDir, issue.branch, `WIP: paused ${reason} in the ${stageName} (sandcastle-pro)`);
  await store.pause(issue, pausedAt);
  const headline = `**Paused ${reason}** in the ${stageName} (session ${pausedAt.sessionId}).`;
  await store.comment(issue, details ? `${headline}\n\n${details}` : headline);
}

/**
 * Commits any uncommitted changes in the worktrees Sandcastle preserved for `branch`
 * under `.sandcastle/worktrees/`, then removes them so the branch can be checked out again.
 */
async function commitWorkInProgress(repoDir: string, branch: string, message: string): Promise<void> {
  for (const dir of await preservedWorktrees(repoDir, branch)) {
    if (await git(dir, "status", "--porcelain")) {
      await git(dir, "add", "-A");
      await git(dir, "commit", "-q", "--no-verify", "-m", message);
    }
    await git(repoDir, "worktree", "remove", "--force", dir);
  }
}

/** The worktrees Sandcastle preserved for `branch` under `.sandcastle/worktrees/`. */
async function preservedWorktrees(repoDir: string, branch: string): Promise<string[]> {
  const listing = await git(repoDir, "worktree", "list", "--porcelain");
  return listing
    .split(/\n\s*\n/)
    .filter((entry) => entry.split("\n").includes(`branch refs/heads/${branch}`))
    .map((entry) => /^worktree (.+)$/m.exec(entry)?.[1])
    .filter((path): path is string => path !== undefined && path.includes("/.sandcastle/worktrees/"));
}

/** Deletes `branch` when it has no commits beyond `target`. Returns whether it did. */
async function deleteBranchIfEmpty(repoDir: string, branch: string, target: string): Promise<boolean> {
  if (!(await git(repoDir, "branch", "--list", branch))) return false;
  if ((await git(repoDir, "rev-list", "--count", `${target}..${branch}`)) !== "0") return false;
  await git(repoDir, "branch", "-D", branch);
  return true;
}

/** The Findings the human must see: Non-critical ones, and any Critical one left unfixed. */
function findingsForHuman(findings: readonly Finding[]): string | undefined {
  const sections = [];
  const unfixedCritical = findings.filter(isUnfixedCritical);
  const nonCritical = findings.filter((f) => f.severity === "non-critical");
  if (unfixedCritical.length > 0) {
    sections.push(bullets("Review Session: Critical Findings not fixed", unfixedCritical.map((f) => f.description)));
  }
  if (nonCritical.length > 0) {
    sections.push(bullets("Review Session: Non-critical Findings", nonCritical.map((f) => f.description)));
  }
  return sections.length > 0 ? sections.join("\n\n") : undefined;
}

function isUnfixedCritical(finding: Finding): boolean {
  return finding.severity === "critical" && !finding.fixed;
}

function bullets(heading: string, items: readonly string[]): string {
  return `**${heading}**\n\n${items.map((item) => `- ${item}`).join("\n")}`;
}

function summary(headline: string, branch: string, gate: string, sections: readonly (string | undefined)[]): string {
  const body = sections.filter((s) => s !== undefined);
  return [`${headline} Branch: ${branch}. Gate: ${gate}.`, ...(body.length > 0 ? body : ["No Findings to report."])].join("\n\n");
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd })).stdout.trim();
}

async function branchExists(repoDir: string, branch: string): Promise<boolean> {
  return (await git(repoDir, "branch", "--list", branch)) !== "";
}

async function ensureBranch(repoDir: string, branch: string, from: string): Promise<void> {
  const exists = await git(repoDir, "branch", "--list", branch);
  if (!exists) await git(repoDir, "branch", branch, from);
}

/** Writes the Issue's Gate log, naming the commit it ran on. Returns the path relative to the repo root. */
async function writeIssueGateLog(repoDir: string, issue: Issue, gate: GateResult): Promise<string> {
  const header = `Issue ${issue.id}, branch ${issue.branch} at ${await git(repoDir, "rev-parse", "--short", issue.branch)}`;
  return writeGateLog(repoDir, issue.id, [header], gate);
}

async function withWorktree<T>(repoDir: string, branch: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const parent = await mkdtemp(join(tmpdir(), "sandcastle-pro-worktree-"));
  const dir = join(parent, "worktree");
  await git(repoDir, "worktree", "add", "-q", dir, branch);
  try {
    return await fn(dir);
  } finally {
    await git(repoDir, "worktree", "remove", "--force", dir);
    await rm(parent, { recursive: true, force: true });
  }
}
