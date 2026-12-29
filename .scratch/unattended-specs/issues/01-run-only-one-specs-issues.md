# 01: Run only one Spec's Issues

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/unattended-specs/spec.md` (stories 1–4)

**What to build:** `sandcastle-pro run --spec <feature>` does everything a Run does today, but sees only the Issues of that Spec. Without `--spec`, a Run behaves as it does now.

- [x] With `--spec`, a Run picks the lowest-numbered ready Issue of that Spec, even when another Spec has a lower-numbered ready one.
- [x] Catch-up marks only that Spec's merged Issues `done`, and leaves another Spec's Issue files unchanged.
- [x] A `paused` Issue of another Spec isn't resumed. One of this Spec is resumed first, as today.
- [x] Another Spec's `awaiting-merge` Issues don't count as part of the Stack: nothing is stacked on them, and they never make the Stack ambiguous.
- [x] The messages about blocked Issues, the "Next steps" block and "Nothing for a Run to do." cover only that Spec.
- [x] `--spec` works together with `--count N`.
- [x] A Spec with no directory, or without Issues, is refused before anything changes. The message lists the Specs that have Issues, and the exit code isn't 0.
- [x] With a branch other than the default one checked out, that branch is the target branch: Issues start from it, and their Pull Requests target it. A test covers this together with `--spec`.
- [x] The usage text and the README describe the option.
- [x] Tests cover the points above with two Specs whose Issue numbers overlap. Existing tests pass unchanged.
