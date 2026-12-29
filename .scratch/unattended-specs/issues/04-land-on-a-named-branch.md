# 04: Land on a branch other than the default one

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/62
Blocked by: None
Stacked on: issue/03-run-only-the-gate

Spec: `.scratch/unattended-specs/spec.md` (story 9)

**What to build:** `land-done --branch <name>` Lands on the named branch. Without the option, the script keeps refusing every branch but the default one. The script is the one in the README, which is also what its tests run.

- [x] `land-done --branch spec/v1` with `spec/v1` checked out commits the changed `done` Issue files and pushes them to `spec/v1` on `origin`, also when the branch has no upstream set.
- [x] When the named branch isn't the one checked out, it fails, names both branches and commits nothing.
- [x] Without the option, it behaves exactly as today, including on a branch that isn't the default one.
- [x] An unknown option, or `--branch` without a name, fails with a short usage line and commits nothing.
- [x] A rejected push gives the same advice as today and an exit code other than 0.
- [x] The README explains the option, and says that an installed copy has to be replaced by hand to get it.
- [x] Tests cover the points above. Existing `land-done` tests pass unchanged.

## Comments

Usage: Implementer 18 input, 5,571 output, 25,024 cache creation, 261,307 cache read; Review Session 4 input, 1,826 output, 18,389 cache creation, 40,304 cache read.

**Review Session: Non-critical Findings**

- With --branch, the README script pushes with `git push -q origin "$target"`. If a tag has the same name as the branch, git rejects the push because the name could mean either one. Pushing `HEAD:refs/heads/$target` would avoid that. This only happens in an unusual repo setup; normal use works and is tested.
- The `named` flag and the one-line `push()` function exist only to choose between `git push` and `git push origin <target>`. Setting the push arguments once when the options are read, for example in a variable or with `set --`, would be simpler and would remove the extra flag.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-04-2026-12-29T06-36-55-132Z.log`).

Usage: Body writer 2 input, 1,146 output, 23,068 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/62

Stacked on Base Issue 03: this Pull Request targets `issue/03-run-only-the-gate`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/61. Merge that Pull Request first.
