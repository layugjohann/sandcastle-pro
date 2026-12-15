# 12: A Review Session's Findings survive a late turn

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/49
Blocked by: None

Spec: none. Found in the Run of 2026-12-15, the same mechanism Issue 04's diagnosis describes for the Implementer.

**What to build:** A Review Session that writes its Findings and then takes one more turn still counts as a finished review, and a failed review never stops the rest of the Run.

**Evidence** (Review Session `5d374826` for Issue 07, 2026-12-15, ended about 08:05 UTC):

- The Review Session started `npm run check` in the background. It then fixed one Critical Finding (commit `2620dd9`), and ended its message with a valid fenced `json` block of Findings followed by `<promise>COMPLETE</promise>`.
- When the background command finished, Claude took one more turn. It said the check had passed, and ended with `<promise>COMPLETE</promise>` again but **no `json` block**.
- The Run then threw "Review Session on issue/07-… returned no structured Findings; Issue 07 stays in-progress." The Gate never ran and no Pull Request was opened. The Run stopped, so Issue 10 never started, and 07 had to be reset to `ready-for-agent` by hand.
- Issue 07's usage comment says "Review Session unknown". Two `result` lines for one iteration fail the "one result line per iteration" check in the Sandcastle adapter.
- **Cause:** the adapter parses the Review Session's Findings (and the body writer's body) from `result.stdout`. That is Sandcastle's `resultText`, which holds only the **last** `result` line. Issue 04 already fixed this for the Implementer's completion signal by watching the stream (`watch.signaled`), but not for the Findings or the body.

- [x] When a Review Session's output holds a valid Findings block in any turn, the Run uses the last valid one, even if a later turn has none.
- [x] The body writer's body is read the same way, so a late turn can't drop it.
- [x] A session with more than one `result` line in one iteration reports its usage instead of "unknown". Per Issue 04's diagnosis, a `result` line's usage is the session's running total, so this is likely the last line's usage. Confirm this before relying on it.
- [x] A Review Session that truly returns no valid Findings sends its Issue to `ready-for-human` with a comment saying why, and the Run goes on to the next Issue instead of stopping. The Gate still never runs on a failed review.
- [x] The review prompt asks the Review Session not to run commands in the background, so it ends on its own report.
- [x] Regression tests, using the fake agent and the adapter's existing tests: a Findings block followed by a later turn without one is parsed; a missing block sends the Issue to `ready-for-human` and the next Issue still runs.
- [x] `npm run check` passes.

## Comments

**Implementer, 2026-12-16.** The adapter now saves every text Claude writes in its stream (each assistant message and each `result` line). It reads the Findings and the body writer's body from the last valid fenced `json` block in any of them, so a later turn without a block, or with a broken one, can't hide them.

**Usage, confirmed.** I couldn't run `claude -p` here because the sandbox has no login. Instead I read the docs embedded in the installed Claude Code binary (2.1.347). They describe a `result` line's `modelUsage` as a running total for the whole process: "read the latest result rather than summing across results". They also say `usage` might not be: "usage where that is a running total; a per-turn main-loop usage keeps its turn-end value". So the last line's `usage` could undercount a late turn. When an iteration prints more than one `result` line, the adapter now counts the last line's `modelUsage`, summed over models. An iteration with one line still counts its `usage`, as before. The usage is still "unknown" when an iteration prints no `result` line, or prints several without `modelUsage`.

**Failed review.** A Review Session with no valid Findings now sends its Issue to `ready-for-human` with a "Review Session failed" comment, and the Run goes on to the next Issue. The Gate doesn't run and no Pull Request is opened. The CLI still exits 1 for it, as it did when the Run threw.

Usage: Implementer 110 input, 24,340 output, 89,671 cache creation, 3,876,013 cache read; Review Session 40 input, 7,635 output, 48,847 cache creation, 936,935 cache read.

**Review Session: Non-critical Findings**

- watchStream sets each result line's iteration from a counter in buildPrintCommand, which works only because Sandcastle calls buildPrintCommand exactly once per iteration. A short note that relies on that or a test against it would protect callUsage from a future Sandcastle change.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-12-2026-12-15T17-16-31-446Z.log`).

Usage: Body writer 2 input, 1,297 output, 28,613 cache creation, 12,013 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/49
