# 03: The catch-up step detects merged Issues, and a Run never stacks on a merged branch

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/40
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 35–38)

**What to build:** On discovered-ai-tool, with `"stack": "run"` and `"pullRequest": true`, a Run missed two merged Pull Requests. It then built a new Issue on a branch that was already merged and deleted. Diagnose this against the evidence below, write the cause under `## Comments`, then fix it.

**Evidence** (from the discovered-ai-tool repo, which the sandbox can't read):

- **Issue 04.** Its Pull Request (#4, head `issue/04-fixtures-and-evidence`, base `main`) was merged on GitHub at 2026-12-12T12:43:36Z. The repo has "Automatically delete head branches" on, so GitHub deleted the remote branch, and the user had also deleted the local branch. The next Run, at about 13:41Z on 2026-12-12, didn't mark 04 `done`. It still treated 04 as `awaiting-merge` and as the top of the Stack, and started Issue 08 as a Stacked Issue on `issue/04-fixtures-and-evidence`. Issue 08's Gate passed only because that old base had no UI. Then `gh pr create` failed with "Head sha can't be blank, Base sha can't be blank, No commits between issue/04-fixtures-and-evidence and issue/08-core-messages-and-email-cap, Base ref must be a branch". The user's note on Issue 04: "the Run could not detect it because the local branch had been deleted."
- **Issue 08.** Its branch was fixed by hand: `main` merged in, plus a code fix. It was published as Pull Request #7 (base `main`) and merged at 2026-12-12T14:16:35Z. The user's note: "the Run could not detect it because this file on `main` differs from the branch tip."
- **Probable cause, to confirm.** Issue 16 (`.scratch/sandcastle-pro/issues/16-…`) made the catch-up step check that the working copy's Issue file matches the file at the tip of the Issue branch, and leave the Issue `awaiting-merge` with a warning when it doesn't. With the local branch deleted (04) or the file changed by hand (08), that check fails, so a merged Issue stays `awaiting-merge`, and with `"run"` it can become the top of the Stack.

- [x] The cause is written under `## Comments` before the fix.
- [x] An Issue whose Pull Request is merged into the target branch is marked `done` when its local branch no longer exists.
- [x] An Issue whose Pull Request is merged is marked `done` when its Issue file on the target branch differs from the branch's copy. The merged state on GitHub is the authority. Other uncommitted changes in the working copy are still never touched.
- [x] Choosing the top of the Stack never picks an Issue whose Pull Request is merged or closed.
- [x] When the Run can't tell whether a Pull Request is merged (for example, `gh` fails), it warns, naming the Issue and the reason, and doesn't stack on that Issue.
- [x] Regression tests in the existing Run and stacking tests replay both cases above with a fake `Publisher` and real temp git repos.
- [x] `npm run check` passes.

## Comments
**Diagnosis (cause, before the fix).** Confirmed: the Issue 16 check is the cause, together with the Stack's top being chosen from the Issue files alone.

- With `pullRequest` on, the only way a merged Issue reaches `done` is `pullMergedIssueFiles` in `src/run-workflow.ts`. Before it discards the local edit and pulls, it calls `differenceFromBranch`, which reads the Issue file from `refs/heads/<Issue branch>` and requires the working copy's file to be byte-identical. That check fails when the local branch is gone ("it is not on the local branch") or when the file differs ("it differs from the file at the tip"). The Run then only logs a warning and leaves the Issue `awaiting-merge`, even though GitHub said `MERGED` into the target branch.
- **Issue 04.** This is the case where the check fails because the branch isn't there. One detail: since `fe6bc9c`, a Run refuses to start an Issue on a `Stacked on:`/`stackOn` branch that is missing locally ("Stacked on a missing branch"). So at 13:41Z the local `issue/04-fixtures-and-evidence` most likely still existed, and the check failed on "differs from the tip". A plausible reason: Issue 04 was started three times, and the later Runs appended comments to the working copy that were never committed onto the branch. The sandbox can't read that repo, so this part is inferred. Once the local branch was deleted, every later Run fails it on "not on the local branch". Both paths go through the same check. The `gh pr create` errors ("Base ref must be a branch", "Head sha can't be blank") show that the remote branch was already deleted by GitHub.
- **Issue 08.** Its branch was fixed by hand (`main` merged in, a code fix) and its `Pull Request:` line was added by hand, so the working copy's file differs from the file at the branch tip. The check fails on "differs from the tip".
- **Why the Run stacked on 04.** `stackState` in `src/issue-store.ts` picks the top of the Stack from the Issue files only: any `awaiting-merge` Issue that nothing is stacked on. A merged Issue that catch-up failed to move, or one whose Pull Request state couldn't be read, therefore stays a candidate top. The Run's only guard is the local-branch check, which doesn't see a merged Pull Request or a deleted remote branch.

**Fix.** For a Pull Request GitHub reports as merged into the target branch, catch-up no longer compares the file with the branch. It fetches the target branch, discards the local edits to the Issue's file and its Base Issues' files that the pull changes, runs `git pull --ff-only`, and marks the Issue `done`. A local edit the pull doesn't change is kept, so a Base Issue an earlier Run marked `done`, not yet Landed, stays `done` and can't become the top of the Stack. When the discarded edit differs from the merged file, it logs a note saying the merged file replaced it. Other files are never touched. If the fetch or pull fails, or the target branch isn't checked out, the files are put back and the Issue stays `awaiting-merge` with a warning, as before. The Run also records each `awaiting-merge` Issue whose Pull Request is merged, closed or unreadable, and never starts a new Issue stacked on it. Instead it warns, naming the Issue and the reason.

Usage: Implementer unknown; Review Session 24 input, 13,451 output, 66,033 cache creation, 720,312 cache read.

**Review Session: Non-critical Findings**

- The 'fix the branch by hand on origin' helper is duplicated in test/pull-request.test.ts (fixBranchOnOrigin) and test/stacked-issues.test.ts (fixFirstOnOrigin); it could be shared, as mergeOnOrigin nearly is.
- markMergedIssuesDone uses caughtUp.includes(issue) inside a loop over merged.pull to find the Issues that didn't catch up; a Set, or a filter of merged.pull, would be simpler.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-03-2026-12-14T14-32-11-853Z.log`).

Usage: Body writer 2 input, 1,345 output, 37,251 cache creation, 12,015 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/40
