# 15: Recover from a Pull Request merged into its Base Issue's branch

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/51
Blocked by: None
Stacked on: issue/13-retried-issue-file-merges-cleanly

Spec: none. Found in the mock AFK loop test of 2026-12-16 (throwaway repo `afk-loop-mock`).

**What to build:** Merging a Stacked Issue's Pull Request into its Base Issue's branch, instead of into the target branch, is an easy slip. The README warns about it, and the human made the same kind of slip in this repo with #45. Today it leaves the loop stuck with misleading advice. Make the Run notice when that work has reached the target branch anyway, and make it say clearly what's wrong when catch-up can't run.

**Evidence:**

- Pull Request 2 (Issue 02, stacked on 01) was merged into `issue/01-slugify` while Pull Request 1 still had a conflict. Pull Request 1 was then fixed and merged into `main`, so Issue 02's commits were on `main`.
- The next Run warned "Issue 02's Pull Request … was merged into issue/01-slugify … Merge its Base Issue's Pull Request first", though Pull Request 1 was already merged. Then catch-up's `git pull --ff-only origin main` failed, because the working copy's uncommitted Issue 02 file (from the Run that opened Pull Request 2) "would be overwritten by merge". Catch-up refreshes the files only of Issues whose Pull Requests merged into the target branch, so 02's file blocked the pull, and Issue 01 wasn't caught up either.
- That failure appeared only in a long warning. The Next steps still said "Merge these Pull Requests: Issue 01 #1, Issue 02 #2", both already merged, and nothing said that catch-up had failed.
- `git pull --ff-only --autostash` left a conflicted Issue file. The next Run still went ahead with an unmerged file in the working copy, failed its pull again, and printed the same Next steps.
- In every later Run, Issue 02 stayed `awaiting-merge` with Pull Request 2 listed to merge. The only way out was to set `done` by hand.

- [x] During catch-up, an Issue whose Pull Request was merged into another branch is marked `done` once that Pull Request's merge commit (or its branch tip) is an ancestor of the target branch on the remote. It's reported like any other caught-up Issue.
- [x] Catch-up refreshes the working-copy files of those Issues too, before it pulls, so their uncommitted files don't block the pull.
- [x] When catch-up's pull still fails, the Next steps start with that: one line naming the reason and the command to fix it, for example "the working copy has local changes to …: run `git stash`, run again, then `git stash pop`". Pull Requests that are already merged are never listed under "Merge these Pull Requests".
- [x] A Run that finds unmerged (conflicted) files in the working copy stops before catch-up, names the files, and says how to resolve them.
- [x] Regression tests with the fake publisher: a Stacked Issue merged into its Base Issue's branch, after the Base Issue is merged into the target branch, is marked `done`; a failed catch-up pull shows up in the Next steps.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 44 input, 22,968 output, 83,699 cache creation, 1,461,148 cache read; Review Session 14 input, 6,830 output, 38,858 cache creation, 288,281 cache read.

**Review Session: Non-critical Findings**

- Catch-up now fetches origin's target branch twice (reachedTarget, then pullMergedIssueFiles). One shared fetch would do.
- whyPullFailed nests a stderr-parsing helper (`files`) and matches git's English messages. Pulling the parser out as a named function would read better. Unrecognised messages fall back to a generic line, so behaviour is safe.
- `firstLine` has no doc comment, unlike the helpers around it.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-15-2026-12-19T07-33-10-389Z.log`).

Usage: Body writer 2 input, 1,238 output, 32,169 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/51

Stacked on Base Issue 13: this Pull Request targets `issue/13-retried-issue-file-merges-cleanly`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/50. Merge that Pull Request first.
