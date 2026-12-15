# 12: A Review Session's Findings survive a late turn

Status: ready-for-agent
Blocked by: None

Spec: none. Found in the Run of 2026-12-15, the same mechanism Issue 04's diagnosis describes for the Implementer.

**What to build:** A Review Session that writes its Findings and then takes one more turn still counts as a finished review, and a failed review never stops the rest of the Run.

**Evidence** (Review Session `5d374826` for Issue 07, 2026-12-15, ended about 08:05 UTC):

- The Review Session started `npm run check` in the background. It then fixed one Critical Finding (commit `2620dd9`), and ended its message with a valid fenced `json` block of Findings followed by `<promise>COMPLETE</promise>`.
- When the background command finished, Claude took one more turn. It said the check had passed, and ended with `<promise>COMPLETE</promise>` again but **no `json` block**.
- The Run then threw "Review Session on issue/07-… returned no structured Findings; Issue 07 stays in-progress." The Gate never ran and no Pull Request was opened. The Run stopped, so Issue 10 never started, and 07 had to be reset to `ready-for-agent` by hand.
- Issue 07's usage comment says "Review Session unknown". Two `result` lines for one iteration fail the "one result line per iteration" check in the Sandcastle adapter.
- **Cause:** the adapter parses the Review Session's Findings (and the body writer's body) from `result.stdout`. That is Sandcastle's `resultText`, which holds only the **last** `result` line. Issue 04 already fixed this for the Implementer's completion signal by watching the stream (`watch.signaled`), but not for the Findings or the body.

- [ ] When a Review Session's output holds a valid Findings block in any turn, the Run uses the last valid one, even if a later turn has none.
- [ ] The body writer's body is read the same way, so a late turn can't drop it.
- [ ] A session with more than one `result` line in one iteration reports its usage instead of "unknown". Per Issue 04's diagnosis, a `result` line's usage is the session's running total, so this is likely the last line's usage. Confirm this before relying on it.
- [ ] A Review Session that truly returns no valid Findings sends its Issue to `ready-for-human` with a comment saying why, and the Run goes on to the next Issue instead of stopping. The Gate still never runs on a failed review.
- [ ] The review prompt asks the Review Session not to run commands in the background, so it ends on its own report.
- [ ] Regression tests, using the fake agent and the adapter's existing tests: a Findings block followed by a later turn without one is parsed; a missing block sends the Issue to `ready-for-human` and the next Issue still runs.
- [ ] `npm run check` passes.

## Comments
