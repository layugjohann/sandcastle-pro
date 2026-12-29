# 03: Run only the Gate

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/unattended-specs/spec.md` (stories 7, 8)

**What to build:** `sandcastle-pro gate` runs the project's configured Gate commands on what is checked out, using the same code as the Gate in a Run. It needs no Issue, agent or token.

- [x] It runs the commands in the configured order, in the root of the current checkout, and stops at the first failure.
- [x] It exits 0 when every command passed, and 1 when one failed. Then the last lines printed name the command that failed.
- [x] A missing or invalid config gives the same message as in a Run, and an exit code other than 0 and 1, so that a caller can tell it from a failing Gate.
- [x] The full output is saved with the other Gate logs, and the path of the log is printed.
- [x] With uncommitted changes in the checkout, it says so and runs anyway.
- [x] It changes no Issue file, commits nothing and pushes nothing.
- [x] The usage text and the README describe the command.
- [x] Tests cover a passing Gate, a failing one, a missing config and uncommitted changes.
