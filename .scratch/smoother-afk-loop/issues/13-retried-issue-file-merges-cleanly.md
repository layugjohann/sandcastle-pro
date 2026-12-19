# 13: A retried Issue's Pull Request merges cleanly

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/50
Blocked by: None

Spec: none. Found in the mock AFK loop test of 2026-12-16 (throwaway repo `afk-loop-mock`). It happened twice, on Pull Requests 1 and 3.

**What to build:** When a Run picks up an Issue whose branch is left over from an earlier Run, its Pull Request doesn't conflict with the target branch on the Issue's own file. This must hold after the human has committed that Issue file on the target branch, which is what the Next steps tell them to do ("edit the Issue and set `ready-for-agent`").

**Evidence:**

- Issue 01 failed the Gate in Run 1. The Run wrote a "Gate failed" comment into the working copy's Issue file. The human set `ready-for-agent` and committed the file on `main`, so `main` now held Run 1's comments.
- Run 2 found `issue/01-slugify` already ahead of `main`, skipped the Implementer (Issue 04), passed the Gate and opened Pull Request 1. GitHub reported it as conflicting, in `.scratch/text-utils/issues/01-slugify.md` only. The branch's copy had a `## Comments` section with Run 2's comments only. `main`'s copy had a different `## Comments` section with Run 1's comments. Each side appended its own lines in the same place.
- The same thing happened to Issue 03. It went to `needs-info`, the human fixed the Spec and committed the Issue on `main` as `ready-for-agent`, and Run 2's leftover branch was published.
- **Cause:** before publishing, `commitIssueFile` three-way merges the working copy's Issue file into the branch's copy. As the merge base it uses the file as it is *now* on the base branch (`showFile(repoDir, base, file)`). A leftover branch was cut from an older commit of the base branch. So the comments the human committed after that look as if the branch deleted them, and they are dropped from the branch. Git then sees two different edits to the same lines.

- [x] Before publishing, the Issue branch has the base branch's current copy of the Issue file as an ancestor, for example by merging the base branch into the Issue branch first, or by committing the merged file in a merge commit. Either way, git's own merge of the Pull Request finds no conflict in the Issue file.
- [x] The merged Issue file on the branch keeps the comments from both Runs, in order, and the branch's `Status:` and `Pull Request:` lines.
- [x] A fresh branch, the usual case, is unchanged: no extra merge commit when the base branch hasn't moved since the branch was cut.
- [x] Changes outside the Issue file never land on the branch this way unless the base branch really moved. If merging the base branch would conflict in code, the Run doesn't merge it: it comments on the Issue and publishes as it does today.
- [x] A regression test: an Issue with a leftover branch, whose file was committed on the target branch with an extra comment, gets a Pull Request branch that `git merge-tree` merges into the target branch without conflict.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 28 input, 11,716 output, 44,326 cache creation, 545,111 cache read; Review Session 24 input, 8,810 output, 35,901 cache creation, 430,068 cache read.

**Review Session: Non-critical Findings**

- mergeBaseIntoBranch in src/run-workflow.ts does several things: decides whether to merge, runs the merge, resolves an Issue-file conflict, sorts out failures and comments on the Issue. The conflict handling inside the worktree callback could be split into its own function at that seam.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-13-2026-12-19T07-11-22-013Z.log`).

Usage: Body writer 2 input, 1,401 output, 21,088 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/50
