# 05: Run the Implementer again on an Issue that has commits

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/63
Blocked by: 02
Stacked on: issue/04-land-on-a-named-branch

Spec: `.scratch/unattended-specs/spec.md` (story 10)

**What to build:** `sandcastle-pro run --spec <feature> --issue <NN> --reimplement` runs the Implementer on the named Issue even when its branch already has commits. This is for an Issue that failed and that I corrected before setting it back to `ready-for-agent`. Without the option, the Run still skips the Implementer there.

- [x] With the option, a `ready-for-agent` Issue whose branch has commits goes through the Implementer, the Review Session and the Gate. The existing commits stay on the branch, and the Implementer adds to them.
- [x] The Implementer gets the Issue as it is now, including my changes and the comments of earlier Runs. Its prompt says that the branch already has commits from an earlier attempt, and to change them where the Issue or those comments ask for it.
- [x] Before the Implementer starts, a branch that is behind its base is caught up with it, as happens today when the Implementer is skipped. A conflict has the same result as today.
- [x] If the Implementer adds no commits, the Run goes on to the Review Session and the Gate.
- [x] A comment on the Issue says that the Implementer ran again, instead of "Implementer skipped".
- [x] On an Issue whose branch has no commits yet, the option changes nothing.
- [x] A `paused` Issue is resumed in the stage it stopped in, with or without the option.
- [x] `--reimplement` without `--issue` is a usage error.
- [x] The usage text and the README describe the option. The README also mentions it where it says that the Implementer is skipped, and where it says to set a failed Issue back to `ready-for-agent`.
- [x] Tests cover the points above. Existing tests pass unchanged.

## Comments

Usage: Implementer 42 input, 13,371 output, 65,877 cache creation, 1,170,633 cache read; Review Session 12 input, 3,362 output, 31,861 cache creation, 212,904 cache read.

**Review Session: Non-critical Findings**

- catchUpWithBase takes a beforeImplementer flag only to choose between two wordings of the stage lists; passing the stage wording in directly would be simpler.
- In runIssue, `options.issue !== undefined` in the `again` condition is redundant: runWorkflow already throws when reimplement is set without issue.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-05-2026-12-29T06-47-38-807Z.log`).

Usage: Body writer 2 input, 1,464 output, 32,435 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/63

Stacked on Base Issue 04: this Pull Request targets `issue/04-land-on-a-named-branch`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/62. Merge that Pull Request first.
