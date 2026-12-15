# 15: Recover from a Pull Request merged into its Base Issue's branch

Status: ready-for-agent
Blocked by: None

Spec: none. Found in the mock AFK loop test of 2026-12-16 (throwaway repo `afk-loop-mock`).

**What to build:** Merging a Stacked Issue's Pull Request into its Base Issue's branch, instead of into the target branch, is an easy slip. The README warns about it, and the human made the same kind of slip in this repo with #45. Today it leaves the loop stuck with misleading advice. Make the Run notice when that work has reached the target branch anyway, and make it say clearly what's wrong when catch-up can't run.

**Evidence:**

- Pull Request 2 (Issue 02, stacked on 01) was merged into `issue/01-slugify` while Pull Request 1 still had a conflict. Pull Request 1 was then fixed and merged into `main`, so Issue 02's commits were on `main`.
- The next Run warned "Issue 02's Pull Request … was merged into issue/01-slugify … Merge its Base Issue's Pull Request first", though Pull Request 1 was already merged. Then catch-up's `git pull --ff-only origin main` failed, because the working copy's uncommitted Issue 02 file (from the Run that opened Pull Request 2) "would be overwritten by merge". Catch-up refreshes the files only of Issues whose Pull Requests merged into the target branch, so 02's file blocked the pull, and Issue 01 wasn't caught up either.
- That failure appeared only in a long warning. The Next steps still said "Merge these Pull Requests: Issue 01 #1, Issue 02 #2", both already merged, and nothing said that catch-up had failed.
- `git pull --ff-only --autostash` left a conflicted Issue file. The next Run still went ahead with an unmerged file in the working copy, failed its pull again, and printed the same Next steps.
- In every later Run, Issue 02 stayed `awaiting-merge` with Pull Request 2 listed to merge. The only way out was to set `done` by hand.

- [ ] During catch-up, an Issue whose Pull Request was merged into another branch is marked `done` once that Pull Request's merge commit (or its branch tip) is an ancestor of the target branch on the remote. It's reported like any other caught-up Issue.
- [ ] Catch-up refreshes the working-copy files of those Issues too, before it pulls, so their uncommitted files don't block the pull.
- [ ] When catch-up's pull still fails, the Next steps start with that: one line naming the reason and the command to fix it, for example "the working copy has local changes to …: run `git stash`, run again, then `git stash pop`". Pull Requests that are already merged are never listed under "Merge these Pull Requests".
- [ ] A Run that finds unmerged (conflicted) files in the working copy stops before catch-up, names the files, and says how to resolve them.
- [ ] Regression tests with the fake publisher: a Stacked Issue merged into its Base Issue's branch, after the Base Issue is merged into the target branch, is marked `done`; a failed catch-up pull shows up in the Next steps.
- [ ] `npm run check` passes.
