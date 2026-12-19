# 16: Next steps wording, and needs-info only for real Spec disagreements

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/52
Blocked by: None
Stacked on: issue/15-pull-request-merged-into-its-base-branch

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 29–34). Found in the mock AFK loop test of 2026-12-16 (throwaway repo `afk-loop-mock`).

**What to build:** Small fixes, so the Next steps never contradict themselves and an Issue goes to `needs-info` only when the Spec is really wrong.

**Evidence:**

- The last Run printed "Next steps: - Nothing to do. - Run `land-done` to Land Issue 03, which this Run marked done." The first line contradicts the second.
- When no Issue was marked `done`, the Next steps still ended with "…the next Run marks their Issues done; then run `land-done` again." There was no first `land-done` to repeat.
- Issue 03 went to `needs-info` because the Spec asked to remove a trailing hyphen that `slugify` never leaves: a redundant step, not a contradiction. The code met the Spec, and the Gate would have passed. Issues 10 and 11 in this repo also went to `needs-info` over wording, which cost two Runs.

- [x] "Nothing to do." is shown only when there's truly nothing for the human to do. When there's something to Land, the block gives the `land-done` line alone, or "Nothing for a Run to do" followed by it.
- [x] The closing reminder says "then run `land-done`", and adds "again" only when the block already told them to run it.
- [x] The review prompt says a Spec disagreement is one where meeting the Issue would break the Spec, or the Spec is impossible or contradicts itself. A redundant step, a wording nit or a missing detail the Implementer reasonably filled in is a non-critical Finding, not a Spec disagreement.
- [x] Tests for the two wording cases in the existing next-steps tests, and a prompt test that the review prompt contains the needs-info threshold.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 26 input, 4,900 output, 37,700 cache creation, 511,198 cache read; Review Session 18 input, 3,251 output, 31,346 cache creation, 326,359 cache read.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-16-2026-12-19T07-41-43-321Z.log`).

Usage: Body writer 2 input, 1,468 output, 27,165 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/52

Stacked on Base Issue 15: this Pull Request targets `issue/15-pull-request-merged-into-its-base-branch`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/51. Merge that Pull Request first.
