# 02: Run one named Issue

Status: ready-for-agent
Blocked by: 01

Spec: `.scratch/unattended-specs/spec.md` (stories 5, 6)

**What to build:** `sandcastle-pro run --spec <feature> --issue <NN>` catches up as usual, then works on exactly that Issue, whatever other Issues are ready.

- [ ] The named Issue is built even when lower-numbered Issues of the Spec are ready.
- [ ] A named Issue that is `paused` is resumed. When a different Issue is `paused`, the named one is still the one worked on, and the output mentions the paused one.
- [ ] `7` and `07` name the same Issue.
- [ ] Blockers and stacking rules still apply. A named Issue that can't start is refused with the reason (its status, its unfinished blockers, or an ambiguous Stack), and the exit code isn't 0. The Run never builds another Issue instead.
- [ ] A number that doesn't exist in the Spec is refused, and the message names the Spec.
- [ ] `--issue` without `--spec`, or together with `--count`, is a usage error.
- [ ] The usage text and the README describe the option.
- [ ] Tests cover the points above. Existing tests pass unchanged.
