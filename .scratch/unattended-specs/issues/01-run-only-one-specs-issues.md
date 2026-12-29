# 01: Run only one Spec's Issues

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/59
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

## Comments

Usage: Implementer 40 input, 16,969 output, 100,224 cache creation, 1,589,410 cache read; Review Session 10 input, 2,388 output, 31,408 cache creation, 177,401 cache read.

**Review Session: Non-critical Findings**

- checkSpec is called both in src/cli.ts (before loadConfig/resolveAuth) and again at the start of runWorkflow, so the CLI path scans .scratch/ twice. The early CLI call is there so a typo is reported before the token is read; the second call could be skipped or the comment could say why both exist.
- Duplicated logic: specsWithIssues re-implements the scan of .scratch/<feature>/issues/ that createIssueStore's listIssueFiles already does, and init.ts has a third similar scan (hasIssues). A shared helper would avoid the three drifting apart.
- In src/run-workflow.ts the import list puts checkSpec after mergeIssueFile, breaking the alphabetical order the surrounding imports follow.
- No test runs the CLI to check that a refused --spec exits with a non-zero code. It works today because main()'s rejection handler exits 1, but only runWorkflow's throw is tested.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-01-2026-12-29T05-33-08-382Z.log`).

Usage: Body writer 2 input, 1,359 output, 31,764 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/59
