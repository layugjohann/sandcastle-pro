import type { StackMode } from "./config.js";
import type { Issue, Status } from "./issue-store.js";

/** An Issue a Run stopped, with the status it was left in. */
export interface StoppedIssue {
  issue: Issue;
  status: Extract<Status, "ready-for-human" | "paused" | "needs-info">;
}

export interface NextStepsInput {
  /** Issues the Run's catch-up step marked `done` in the working copy, so they need Landing. */
  done: readonly Issue[];
  /** Every Issue left `awaiting-merge`, in any order. */
  awaitingMerge: readonly Issue[];
  /** Issues that stopped during the Run, in the order they stopped. */
  stopped: readonly StoppedIssue[];
  stack: StackMode;
  pullRequest: boolean;
  targetBranch: string;
}

const WHAT_TO_DO: Record<StoppedIssue["status"], string> = {
  "ready-for-human": "fix by hand, or edit the Issue and set `ready-for-agent`",
  paused: "run again after the usage window resets",
  "needs-info": "fix the Spec or the Issue",
};

/** The "Next steps" block a Run ends with: what to Land, what to merge and in what order, and what stopped. */
export function formatNextSteps(input: NextStepsInput): string {
  const { done, stopped, stack, pullRequest, targetBranch } = input;
  const lines = ["Next steps:"];
  const which = done.length === 1 ? `Issue ${done[0]!.id}` : `Issues ${done.map((i) => i.id).join(", ")}`;
  const toMerge = stack ? bottomUp(input.awaitingMerge) : byIssueOrder(input.awaitingMerge);
  if (toMerge.length === 0 && stopped.length === 0) {
    // A Run that only caught up: nothing to merge or unblock, but the last batch may still need Landing.
    lines.push("- Nothing to do.");
    if (done.length > 0) lines.push(`- Run \`land-done\` to Land ${which}, which this Run marked done.`);
    return lines.join("\n");
  }
  if (done.length > 0) lines.push(`- First run \`land-done\` to Land ${which}, which this Run marked done.`);
  if (toMerge.length > 0) {
    const what = pullRequest ? "Pull Requests" : `branches into ${targetBranch}`;
    lines.push(stack ? `- Merge these ${what} from the bottom up, with merge commits:` : `- Merge these ${what}:`);
    toMerge.forEach((issue, i) => {
      const where = pullRequest && issue.pullRequest ? issue.pullRequest : `\`${issue.branch}\``;
      lines.push(`  ${i + 1}. Issue ${issue.id}: ${where}`);
    });
  }
  for (const { issue, status } of stopped) {
    lines.push(`- Issue ${issue.id} is ${status}: ${WHAT_TO_DO[status]}.`);
  }
  if (toMerge.length > 0) {
    const merged = pullRequest ? "those Pull Requests" : "those branches";
    lines.push(`- Once ${merged} are merged, the next Run marks their Issues done; then run \`land-done\` again.`);
  }
  return lines.join("\n");
}

function byIssueOrder(issues: readonly Issue[]): Issue[] {
  return [...issues].sort((a, b) => Number(a.id) - Number(b.id) || a.path.localeCompare(b.path));
}

/** Bottom of the Stack first: each Issue after the Issue it is stacked on, ties in Issue order. */
function bottomUp(issues: readonly Issue[]): Issue[] {
  const byBranch = new Map(issues.map((i) => [i.branch, i]));
  const depths = new Map<Issue, number>();
  const depth = (issue: Issue, seen: Set<Issue>): number => {
    const known = depths.get(issue);
    if (known !== undefined) return known;
    const base = issue.stackedOn === undefined ? undefined : byBranch.get(issue.stackedOn);
    // A cycle can only come from hand-edited `Stacked on:` lines; treat its entry as a bottom.
    const d = base === undefined || seen.has(base) ? 0 : depth(base, new Set(seen).add(issue)) + 1;
    depths.set(issue, d);
    return d;
  };
  for (const issue of issues) depth(issue, new Set([issue]));
  return byIssueOrder(issues).sort((a, b) => depths.get(a)! - depths.get(b)!);
}
