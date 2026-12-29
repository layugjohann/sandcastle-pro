# 02: Run one named Issue

Status: ready-for-agent
Blocked by: 01

Spec: `.scratch/unattended-specs/spec.md` (stories 5, 6)

**What to build:** `sandcastle-pro run --spec <feature> --issue <NN>` catches up as usual, then works on exactly that Issue, whatever other Issues are ready.

- [x] The named Issue is built even when lower-numbered Issues of the Spec are ready.
- [x] A named Issue that is `paused` is resumed. When a different Issue is `paused`, the named one is still the one worked on, and the output mentions the paused one.
- [x] `7` and `07` name the same Issue.
- [x] Blockers and stacking rules still apply. A named Issue that can't start is refused with the reason (its status, its unfinished blockers, or an ambiguous Stack), and the exit code isn't 0. The Run never builds another Issue instead.
- [x] A number that doesn't exist in the Spec is refused, and the message names the Spec.
- [x] `--issue` without `--spec`, or together with `--count`, is a usage error.
- [x] The usage text and the README describe the option.
- [x] Tests cover the points above. Existing tests pass unchanged.

## Comments

The exit code for a refused named Issue comes from `RunResult.refused`, which the CLI turns into exit 1. The tests check `refused` and the usage errors through `parseRunArgs`, because no test runs the CLI itself. I checked the built CLI's exit code 2 for the usage errors by hand.
