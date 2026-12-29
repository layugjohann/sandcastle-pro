# 04: Land on a branch other than the default one

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/unattended-specs/spec.md` (story 9)

**What to build:** `land-done --branch <name>` Lands on the named branch. Without the option, the script keeps refusing every branch but the default one. The script is the one in the README, which is also what its tests run.

- [ ] `land-done --branch spec/v1` with `spec/v1` checked out commits the changed `done` Issue files and pushes them to `spec/v1` on `origin`, also when the branch has no upstream set.
- [ ] When the named branch isn't the one checked out, it fails, names both branches and commits nothing.
- [ ] Without the option, it behaves exactly as today, including on a branch that isn't the default one.
- [ ] An unknown option, or `--branch` without a name, fails with a short usage line and commits nothing.
- [ ] A rejected push gives the same advice as today and an exit code other than 0.
- [ ] The README explains the option, and says that an installed copy has to be replaced by hand to get it.
- [ ] Tests cover the points above. Existing `land-done` tests pass unchanged.
