# 01: `land-done` commits only `done` Issues, and the README script is tested

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/38
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 46–50)

**What to build:** The `land-done` script in the README's "Optional helper: `land-done`" section sometimes does nothing: no commit, no push, no output, exit status 1. Fix it, make its messages match the repo's conventions, and add a test that runs the script exactly as the README documents it.

**Repro.** On the default branch, have several changed Issue files where the one that sorts last isn't `done`: for example, 01–05 are `done` and 07–10 are `awaiting-merge` or `ready-for-agent`. Run `land-done`. It prints nothing and exits 1, and 01–05 stay uncommitted. This happened on the retail-ops-agent project.

**Cause.** The file list is built by a `while read` loop whose body is `grep -q … "$f" && echo "$f"`. A loop's exit status is that of its last body command. When the last file isn't `done`, `grep -q` fails, so the `files=$(…)` assignment returns 1, and `set -e` stops the script before it prints or commits anything. It only works when the changed Issue file that sorts last happens to be `done`.

**Fix.** Make the loop body succeed when a file doesn't match (`if grep -q …; then echo "$f"; fi`). Check the rest of the script for the same pattern under `set -e`. For example, `git diff | grep '\.md$'` exits 1 when no `.md` file changed. It sits inside a pipeline whose last command is the loop, so it's probably fine, but confirm it.

- [x] With `done` Issues sorting before non-`done` ones, only the `done` Issue files are committed and pushed, and the others stay uncommitted.
- [x] One `done` Issue gives the commit message "Mark Issue NN as done". Several give "Mark Issues NN, MM as done".
- [x] No `done` Issues: prints "land-done: no done Issues to commit." and exits 0.
- [x] Not on the default branch: exits 1 with its existing message.
- [x] When `git push` is rejected because the remote moved on (for example, you merged Pull Requests after the Run), the script says the commit was made and prints the recovery: `git pull --rebase`, then `git push`. It never pulls or rebases on its own.
- [x] A new test extracts the script from the README, so the documented script and the tested one can't drift apart. It runs the script in a temp repo with a local bare `origin` and covers every case above.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 24 input, 6,494 output, 30,940 cache creation, 421,008 cache read; Review Session 10 input, 2,221 output, 27,178 cache creation, 159,663 cache read.

**Review Session: Non-critical Findings**

- test/land-done.test.ts: configure() repeats the git user.email/user.name setup already done in createTempRepo() in test/helpers.ts; a shared helper would avoid the duplication.
- README land-done script: the push-failure branch prints the recovery for any git push failure, not only a rejection because the remote moved on. The wording ('if the remote moved on') keeps it accurate, so behaviour is fine.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-01-2026-12-14T14-01-33-606Z.log`).

Usage: Body writer 2 input, 1,183 output, 24,247 cache creation, 12,015 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/38
