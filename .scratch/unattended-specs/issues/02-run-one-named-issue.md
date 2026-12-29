# 02: Run one named Issue

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/60
Blocked by: 01
Stacked on: issue/01-run-only-one-specs-issues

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

Usage: Implementer 50 input, 22,205 output, 83,507 cache creation, 1,615,350 cache read; Review Session 6 input, 2,956 output, 34,084 cache creation, 95,100 cache read.

**Review Session: Non-critical Findings**

- The --issue validation is written twice: `parseRunArgs` (src/run-args.ts) and `issueNumber` (src/run-workflow.ts) each have the same `^\d+$` / >= 1 check, the needs-spec rule and the not-with-count rule. One shared helper would keep the two from drifting apart.
- Non-null assertions (`options.spec!`, `options.issue!`, `args.spec!`, `whyBlockedInRunMode(...)!`) depend on checks made elsewhere. If `issueNumber` returned the checked spec and number, and `parseRunArgs` returned a discriminated type, the assertions could go.
- No test checks the CLI's exit code for a refused named Issue (1) or for the usage errors (2). The tests stop at `RunResult.refused` and `parseRunArgs`, and the mapping in src/cli.ts was only checked by hand.
- When the named Issue is refused, the Run doesn't say whether another Issue is paused; it does so only when it works on the named one. The Issue only requires the mention in that case, but a refused Run could also say which Issue a later Run would resume.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-02-2026-12-29T05-42-58-895Z.log`).

Usage: Body writer 2 input, 1,169 output, 33,469 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/60

Stacked on Base Issue 01: this Pull Request targets `issue/01-run-only-one-specs-issues`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/59. Merge that Pull Request first.
