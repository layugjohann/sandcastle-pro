# 17: A reused branch catches up with its base before the Review Session and the Gate

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/58
Blocked by: None

Spec: none. Found in the mock AFK loop test of 2026-12-19 (throwaway branch `mock/afk-loop-test` in this repo, since deleted).

**What to build:** When the Run starts an Issue on a branch that already has commits (it skips the Implementer, see Issue 04), and that branch is behind its base, the Run first brings the base's newer work into the branch. The Review Session and the Gate then check what the Pull Request will actually merge, and the Pull Request never opens with a conflict the Run could have seen.

**Evidence:**

- With `"stack": "run"`, Issue 03 was stacked on Issue 02 and went to `needs-info`. A Spec contradiction was planted on purpose.
- In the same Run, Issue 04 was stacked on Issue 02 too. That is correct: an Issue in `needs-info` is not on the Stack.
- Issues 03 and 04 both added a function at the same place in `src/mock-text.ts`, and both added tests at the same place in `test/mock-text.test.ts`.
- Pull Requests 01, 02 and 04 were merged. The human fixed Issue 03 and set it `ready-for-agent`.
- The next Run did the following:
  - removed the `Stacked on:` line;
  - reported that `issue/03-headline` was "1 commit ahead" of the target branch;
  - skipped the Implementer;
  - passed the Gate;
  - opened Pull Request #57.
- GitHub reported #57 as `CONFLICTING`, in both files. Nothing in the Issue or the Next steps warned about it.
- Cause: the branch was never updated with the target branch. The step that merges the base into the branch before publishing runs only when the base changed the Issue file. So the Gate tested the branch without Issue 04's work.

- [x] When the Run reuses a branch whose base has commits the branch doesn't, it merges the base into the branch before the Review Session and the Gate, with a merge commit. That happens whether or not the Issue file changed. Issue-file-only conflicts are still resolved as they are today.
- [x] If that merge conflicts in any other file, the Run doesn't run the Review Session, the Gate or the body writer, and it opens no Pull Request. The branch is left as it was. The Issue goes to `ready-for-human` with a comment naming the conflicting files. Its Next steps line says to merge the base into the branch, resolve the conflicts, and set it back to `ready-for-agent`.
- [x] A test reproduces the evidence: two sibling Issues edit the same lines; one is merged; the other is retried on its existing branch. The test shows the merge before the Gate when the merge is clean, and `ready-for-human` with no Pull Request when it conflicts.
- [x] A reused branch that is already up to date with its base behaves as it does today.

## Comments

**Implementer note**: The new `catchUpWithBase` in `src/run-workflow.ts` runs when the Implementer is skipped and the branch is behind its base. It shares `tryMergeBase` with the merge done before publishing. If the Issue file alone conflicts and can't be resolved, the Run comments "Did not merge" and goes on, as it does today. Any other conflict, or a failed merge, gives the new `base-conflict` outcome: `ready-for-human`, a comment naming the files, and a Next steps line. Like `base-missing`, it makes `run` exit 1, and the README says so. When this merge has been tried, the publish step doesn't try it again, so its comment isn't repeated. The existing test "does not merge the target branch when it conflicts in code" now expects `ready-for-human` and no Pull Request, instead of a published Pull Request.

Usage: Implementer 42 input, 17,146 output, 89,002 cache creation, 1,536,761 cache read; Review Session 6 input, 3,134 output, 30,245 cache creation, 86,406 cache read.

**Review Session: Non-critical Findings**

- In catchUpWithBase, when the merge fails for a reason other than a conflict (so `conflicts` is empty), the Next steps line and the comment still say to 'resolve the conflicts', which is misleading when there aren't any.
- tryMergeBase works out baseCopy and the fork point again, even though mergeBaseIntoBranch has just computed them, so the same git calls run twice. Passing those values in would remove the duplicate logic.
- The `baseMerged: done !== undefined` flag passed to publishPullRequest depends on an unstated link: `done` being set means catchUpWithBase ran. Passing catchUpWithBase's own outcome would make that link explicit.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-17-2026-12-19T11-01-08-650Z.log`).

Usage: Body writer 2 input, 1,491 output, 27,716 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/58
