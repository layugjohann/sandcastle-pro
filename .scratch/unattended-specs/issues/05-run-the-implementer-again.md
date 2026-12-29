# 05: Run the Implementer again on an Issue that has commits

Status: ready-for-agent
Blocked by: 02

Spec: `.scratch/unattended-specs/spec.md` (story 10)

**What to build:** `sandcastle-pro run --spec <feature> --issue <NN> --reimplement` runs the Implementer on the named Issue even when its branch already has commits. This is for an Issue that failed and that I corrected before setting it back to `ready-for-agent`. Without the option, the Run still skips the Implementer there.

- [ ] With the option, a `ready-for-agent` Issue whose branch has commits goes through the Implementer, the Review Session and the Gate. The existing commits stay on the branch, and the Implementer adds to them.
- [ ] The Implementer gets the Issue as it is now, including my changes and the comments of earlier Runs. Its prompt says that the branch already has commits from an earlier attempt, and to change them where the Issue or those comments ask for it.
- [ ] Before the Implementer starts, a branch that is behind its base is caught up with it, as happens today when the Implementer is skipped. A conflict has the same result as today.
- [ ] If the Implementer adds no commits, the Run goes on to the Review Session and the Gate.
- [ ] A comment on the Issue says that the Implementer ran again, instead of "Implementer skipped".
- [ ] On an Issue whose branch has no commits yet, the option changes nothing.
- [ ] A `paused` Issue is resumed in the stage it stopped in, with or without the option.
- [ ] `--reimplement` without `--issue` is a usage error.
- [ ] The usage text and the README describe the option. The README also mentions it where it says that the Implementer is skipped, and where it says to set a failed Issue back to `ready-for-agent`.
- [ ] Tests cover the points above. Existing tests pass unchanged.
