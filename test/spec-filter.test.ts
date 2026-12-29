import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIssueStore, runWorkflow, type Agent, type Config } from "../src/index.js";
import { configWithGate, createTempRepo, fakeAgent, fakePublisher, git, useTempHome, type TempRepo } from "./helpers.js";

useTempHome();

/** Two Specs whose Issue numbers overlap: `alpha` and `beta` each have Issues 01, 02, ... */
const ALPHA = ".scratch/alpha/issues";
const BETA = ".scratch/beta/issues";

function issue(spec: "alpha" | "beta", title: string, status: string, extra = "Do the thing."): string {
  return [`# ${title}`, "", `Status: ${status}`, "", `Spec: \`.scratch/${spec}/spec.md\``, "", extra, ""].join("\n");
}

describe("A Run limited to one Spec", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const statusOf = (path: string) => /^Status:\s*(\S+)/m.exec(repo.read(path))?.[1];

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/alpha/spec.md", "# Spec: alpha\n\nALPHA-SPEC\n");
    repo.write(".scratch/beta/spec.md", "# Spec: beta\n\nBETA-SPEC\n");
  });
  afterEach(() => repo.cleanup());

  /** Gives `branch` one commit off main, and merges it into main when `merged`. */
  function branchWithWork(branch: string, merged: boolean): void {
    git(repo.dir, "checkout", "-q", "-b", branch);
    repo.write(`${branch.replace("/", "-")}.txt`, "work\n");
    repo.commitAll(`work on ${branch}`);
    git(repo.dir, "checkout", "-q", "main");
    if (merged) git(repo.dir, "merge", "-q", "--no-ff", "-m", `merge ${branch}`, branch);
  }

  it("picks the Spec's lowest-numbered ready Issue, though another Spec has a lower-numbered one", async () => {
    repo.write(`${ALPHA}/01-alpha-first.md`, issue("alpha", "01: Alpha first", "ready-for-agent"));
    repo.write(`${BETA}/01-beta-first.md`, issue("beta", "01: Beta first", "needs-triage"));
    repo.write(`${BETA}/02-beta-second.md`, issue("beta", "02: Beta second", "ready-for-agent"));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec: "beta", log });

    expect(result.issues.map((r) => r.issue.path)).toEqual([join(repo.dir, BETA, "02-beta-second.md")]);
    expect(agent.calls[0]!.prompt).toContain("BETA-SPEC");
    expect(statusOf(`${BETA}/02-beta-second.md`)).toBe("awaiting-merge");
    expect(statusOf(`${ALPHA}/01-alpha-first.md`)).toBe("ready-for-agent");
  });

  it("without --spec, still picks the lowest number across every Spec", async () => {
    repo.write(`${ALPHA}/02-alpha-second.md`, issue("alpha", "02: Alpha second", "ready-for-agent"));
    repo.write(`${BETA}/01-beta-first.md`, issue("beta", "01: Beta first", "ready-for-agent"));
    repo.commitAll("add issues");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(result.issues.map((r) => r.issue.branch)).toEqual(["issue/01-beta-first"]);
  });

  it("catches up only the Spec's merged Issues, leaving another Spec's Issue files unchanged", async () => {
    repo.write(`${ALPHA}/01-alpha-merged.md`, issue("alpha", "01: Alpha merged", "awaiting-merge"));
    repo.write(`${BETA}/01-beta-merged.md`, issue("beta", "01: Beta merged", "awaiting-merge"));
    repo.commitAll("add issues");
    branchWithWork("issue/01-alpha-merged", true);
    branchWithWork("issue/01-beta-merged", true);
    const alphaBefore = repo.read(`${ALPHA}/01-alpha-merged.md`);

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec: "beta", log });

    expect(result.done.map((i) => i.branch)).toEqual(["issue/01-beta-merged"]);
    expect(statusOf(`${BETA}/01-beta-merged.md`)).toBe("done");
    expect(repo.read(`${ALPHA}/01-alpha-merged.md`)).toBe(alphaBefore);
    expect(git(repo.dir, "status", "--porcelain", "--", ".scratch/alpha")).toBe("");
    expect(agent.calls).toHaveLength(0);
  });

  it("never resumes another Spec's paused Issue, and resumes one of this Spec first", async () => {
    const paused = (session: string) => `paused\nPaused session: ${session}\nPaused stage: Implementer`;
    repo.write(`${ALPHA}/01-alpha-paused.md`, issue("alpha", "01: Alpha paused", paused("alpha-session")));
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    repo.write(`${BETA}/03-beta-paused.md`, issue("beta", "03: Beta paused", paused("beta-session")));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec: "beta", count: 2, log });

    expect(result.issues.map((r) => r.issue.branch)).toEqual(["issue/03-beta-paused", "issue/01-beta-ready"]);
    expect(agent.calls[0]!.resumeSession).toBe("beta-session");
    expect(agent.calls.map((c) => c.resumeSession)).not.toContain("alpha-session");
    expect(statusOf(`${ALPHA}/01-alpha-paused.md`)).toBe("paused");
  });

  it("picks nothing of another Spec when this one has nothing ready, and says so only about this Spec", async () => {
    repo.write(`${ALPHA}/01-alpha-ready.md`, issue("alpha", "01: Alpha ready", "ready-for-agent"));
    repo.write(`${ALPHA}/02-alpha-blocked.md`, issue("alpha", "02: Alpha blocked", "ready-for-agent", "Blocked by: 03"));
    repo.write(`${ALPHA}/03-alpha-pending.md`, issue("alpha", "03: Alpha pending", "awaiting-merge"));
    repo.write(`${BETA}/01-beta-base.md`, issue("beta", "01: Beta base", "in-progress"));
    repo.write(`${BETA}/02-beta-blocked.md`, issue("beta", "02: Beta blocked", "ready-for-agent", "Blocked by: 01"));
    repo.commitAll("add issues");
    branchWithWork("issue/03-alpha-pending", false);

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec: "beta", log });

    expect(result.issues).toEqual([]);
    expect(agent.calls).toHaveLength(0);
    const printed = output.join("\n");
    expect(printed).toContain("Nothing for a Run to do.");
    expect(printed).toContain("Issue 02 is blocked by 01.");
    expect(printed).not.toContain("blocked by 03");
    // Alpha's awaiting-merge Issue is not in the Next steps.
    expect(printed).not.toContain("issue/03-alpha-pending");
    expect(printed).toContain("Next steps:\n- Nothing to do.");
    expect(statusOf(`${ALPHA}/01-alpha-ready.md`)).toBe("ready-for-agent");
  });

  it("works through up to N of the Spec's Issues with --count N, and none of another Spec's", async () => {
    repo.write(`${ALPHA}/01-alpha-one.md`, issue("alpha", "01: Alpha one", "ready-for-agent"));
    repo.write(`${ALPHA}/02-alpha-two.md`, issue("alpha", "02: Alpha two", "ready-for-agent"));
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-two.md`, issue("beta", "02: Beta two", "ready-for-agent"));
    repo.commitAll("add issues");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), spec: "beta", count: 3, log });

    expect(result.issues.map((r) => r.issue.branch)).toEqual(["issue/01-beta-one", "issue/02-beta-two"]);
    expect(output.join("\n")).toContain("Processed 2 of 3.");
    expect(statusOf(`${ALPHA}/01-alpha-one.md`)).toBe("ready-for-agent");
    expect(statusOf(`${ALPHA}/02-alpha-two.md`)).toBe("ready-for-agent");
  });

  it.each([
    ["a Spec with no directory", "gamma", "does not exist"],
    ["a Spec without Issues", "delta", "has no Issues"],
  ])("refuses %s before anything changes, listing the Specs that have Issues", async (_what, spec, why) => {
    repo.write(".scratch/delta/spec.md", "# Spec: delta\n");
    repo.write(`${ALPHA}/01-alpha-merged.md`, issue("alpha", "01: Alpha merged", "awaiting-merge"));
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    repo.commitAll("add issues");
    branchWithWork("issue/01-alpha-merged", true);
    const head = git(repo.dir, "rev-parse", "HEAD");
    const branches = git(repo.dir, "branch", "--list");

    const agent = fakeAgent(repo.dir);
    const run = runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec, log });

    await expect(run).rejects.toThrow(`Spec "${spec}" ${why}`);
    await expect(run).rejects.toThrow("Specs with Issues: alpha, beta.");
    expect(agent.calls).toHaveLength(0);
    expect(git(repo.dir, "status", "--porcelain")).toBe("");
    expect(git(repo.dir, "rev-parse", "HEAD")).toBe(head);
    expect(git(repo.dir, "branch", "--list")).toBe(branches);
  });
});

describe("A Run limited to one Spec, with stacking and Pull Requests", () => {
  let repo: TempRepo;
  let origin: string;
  let output: string[];
  const log = (line: string) => output.push(line);
  const runConfig = (): Config => ({ ...configWithGate(["true"]), pullRequest: true, stack: "run" });
  const OPEN = Object.fromEntries([1, 2, 3].map((n) => [`https://github.com/owner/repo/pull/${n}`, "OPEN" as const]));

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    origin = mkdtempSync(join(tmpdir(), "sandcastle-pro-origin-"));
    git(origin, "init", "-q", "--bare", "-b", "main");
    git(repo.dir, "remote", "add", "origin", origin);
    repo.write(".scratch/alpha/spec.md", "# Spec: alpha\n");
    repo.write(".scratch/beta/spec.md", "# Spec: beta\n");
  });
  afterEach(() => {
    repo.cleanup();
    rmSync(origin, { recursive: true, force: true });
  });

  /** A fake agent whose Implementer commits a file of each Issue's own, so a Stacked Issue adds work of its own. */
  const markerAgent = (): Agent => ({
    run: (call) => fakeAgent(repo.dir, { files: { [`${call.branch.replace(/^issue\//, "")}.txt`]: "work\n" } }).run(call),
  });

  /** An awaiting-merge Issue of `spec` with its branch, cut from `from`, holding one commit. */
  function awaiting(spec: "alpha" | "beta", slug: string, from = "main", stackedOn?: string): void {
    const dir = spec === "alpha" ? ALPHA : BETA;
    const extra = stackedOn ? `Stacked on: ${stackedOn}\n\nDo it.` : "Do it.";
    repo.write(`${dir}/${slug}.md`, issue(spec, slug, "awaiting-merge", extra));
    repo.commitAll(`add ${slug}`);
    const current = git(repo.dir, "branch", "--show-current");
    git(repo.dir, "branch", `issue/${slug}`, from);
    git(repo.dir, "checkout", "-q", `issue/${slug}`);
    repo.write(`${slug}.txt`, `${slug}\n`);
    repo.commitAll(`${slug}'s work`);
    git(repo.dir, "checkout", "-q", current);
  }

  it("never stacks on another Spec's awaiting-merge Issues, even when they would make the Stack ambiguous", async () => {
    // Two tops in alpha: without --spec, the Run could not pick a base.
    awaiting("alpha", "01-alpha-one");
    awaiting("alpha", "02-alpha-two");
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-two.md`, issue("beta", "02: Beta two", "ready-for-agent"));
    repo.commitAll("add beta");
    git(repo.dir, "push", "-q", "origin", "main");

    const publisher = fakePublisher({ pushFrom: repo.dir, states: OPEN });
    const result = await runWorkflow({ repoDir: repo.dir, agent: markerAgent(), publisher, config: runConfig(), spec: "beta", count: 2, log });

    expect(result.issues.map((r) => [r.issue.branch, r.outcome])).toEqual([
      ["issue/01-beta-one", "awaiting-merge"],
      ["issue/02-beta-two", "awaiting-merge"],
    ]);
    // Beta's first Issue starts from main, and its second is stacked on its first: alpha's Issues are not in the Stack.
    expect(publisher.published.map((p) => [p.branch, p.base])).toEqual([
      ["issue/01-beta-one", "main"],
      ["issue/02-beta-two", "issue/01-beta-one"],
    ]);
    expect(output.join("\n")).not.toMatch(/tops/);
    // The Next steps name only beta's Pull Requests.
    const nextSteps = output.join("\n").split("Next steps:")[1]!;
    expect(nextSteps).toContain("Issue 01: https://github.com/owner/repo/pull/1");
    expect(nextSteps).toContain("Issue 02: https://github.com/owner/repo/pull/2");
    expect(nextSteps).not.toContain("alpha");
  });

  it("without --spec, another Spec's two tops still stop the Run", async () => {
    awaiting("alpha", "01-alpha-one");
    awaiting("alpha", "02-alpha-two");
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.commitAll("add beta");

    const publisher = fakePublisher({ states: OPEN });
    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), publisher, config: runConfig(), log });

    expect(result.issues).toEqual([]);
    expect(output.join("\n")).toContain("The Stack has 2 tops");
  });

  it("uses the checked-out branch as the target branch: Issues start from it and their Pull Requests target it", async () => {
    repo.write(`${ALPHA}/01-alpha-one.md`, issue("alpha", "01: Alpha one", "ready-for-agent"));
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.commitAll("add issues");
    git(repo.dir, "push", "-q", "origin", "main");
    git(repo.dir, "checkout", "-q", "-b", "build/beta");
    repo.write("on-build-branch.txt", "only on build/beta\n");
    repo.commitAll("work only on build/beta");
    git(repo.dir, "push", "-q", "origin", "build/beta");
    const buildTip = git(repo.dir, "rev-parse", "build/beta");

    const publisher = fakePublisher({ pushFrom: repo.dir, states: OPEN });
    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), publisher, config: runConfig(), spec: "beta", log });

    expect(result.issues.map((r) => [r.issue.branch, r.outcome])).toEqual([["issue/01-beta-one", "awaiting-merge"]]);
    expect(publisher.published.map((p) => [p.branch, p.base])).toEqual([["issue/01-beta-one", "build/beta"]]);
    expect(git(repo.dir, "merge-base", "--is-ancestor", buildTip, "issue/01-beta-one")).toBe("");
    expect(git(repo.dir, "rev-parse", "build/beta")).toBe(buildTip);
    expect(git(repo.dir, "branch", "--show-current")).toBe("build/beta");
  });
});

describe("The Issue Store limited to one Spec", () => {
  let repo: TempRepo;
  beforeEach(() => {
    repo = createTempRepo();
  });
  afterEach(() => repo.cleanup());

  it("reads and returns only that Spec's Issues", async () => {
    repo.write(`${ALPHA}/01-alpha-one.md`, issue("alpha", "01: Alpha one", "awaiting-merge", "Stacked on: issue/00-x"));
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "awaiting-merge", "Stacked on: issue/00-x"));
    const store = createIssueStore(repo.dir, { spec: "beta" });

    expect((await store.awaitingMerge()).map((i) => i.branch)).toEqual(["issue/01-beta-one"]);
    expect(await store.byBranch("issue/01-alpha-one")).toBeNull();
    expect((await store.stackedOn("issue/00-x")).map((i) => i.branch)).toEqual(["issue/01-beta-one"]);
    expect(await store.next()).toBeNull();
  });
});
