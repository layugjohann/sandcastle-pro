# 04: A Run doesn't re-implement finished work

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/41
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 41–42)

**What to build:** On discovered-ai-tool, one Run of Issue 04 started three Implementer sessions. The second and third found the work already committed, re-ran the Gate commands and stopped. On Claude Pro, that spends the usage window twice for nothing. Diagnose it against the evidence below, write the cause under `## Comments`, then fix it.

**Evidence** (from discovered-ai-tool's Claude Code session logs, which the sandbox can't read):

| Session | Started (UTC, 2026-12-11) | Prompt | Last line of its final message |
|---|---|---|---|
| `ec16dc31` | 12:04:37 | the Implementer prompt for Issue 04 | `<promise>COMPLETE</promise>` |
| `39b41092` | 12:24:05 | the same Implementer prompt | `<promise>COMPLETE</promise>` |
| `0c495262` | 12:32:23 | the same Implementer prompt | `<promise>COMPLETE</promise>` |

- The branch's commits: 12:06 and 12:11 (the work), 12:30 (a small follow-up), then "Record Issue 04's Run comments" twice at 12:34. There was one Gate log, at 12:34.
- The Issue's Run comment shows Implementer usage of only 127,722 cache-read tokens, which looks like one session's usage rather than three.
- `maxIterations.implementer` defaults to 3, and the Preset passes `<promise>COMPLETE</promise>` to Sandcastle as the completion signal.
- **Probable cause, to confirm:** these are three iterations of one Implementer call. Every session printed the completion signal, but Sandcastle didn't stop the loop. Check how the signal is matched: in the final message or the stream, the exact text, and whether a session resumed for iterations 2 and 3 changes what is checked. Also check whether usage is summed across iterations.

- [x] The cause is written under `## Comments` before the fix.
- [x] When the Implementer prints the completion signal, no further Implementer iteration starts for that Issue.
- [x] Implementer usage reported for an Issue covers every iteration it ran. If it already does, say so in `## Comments`.
- [x] If the cause turns out to be "the Issue was picked again", not iterations: when an Issue's branch already has commits ahead of its base, the Run skips the Implementer and goes straight to the Review Session and the Gate.
- [x] A regression test, using the fake agent in the existing Run tests, shows the Implementer isn't called again after it reports completion.
- [x] `npm run check` passes.

## Comments
**Diagnosis (cause, before the fix).** The sandbox can't read discovered-ai-tool's logs, so this is checked against the code, Sandcastle 0.14.0's source and a reproduction with a fake `claude`. Two causes fit, and the evidence points to the second.

- **How Sandcastle matches the signal.** The match is exact, and the Preset's text matches Sandcastle's. During the stream, Sandcastle notices the signal in any assistant text, but that only starts a 60-second grace timer. Whether another iteration starts is decided afterwards, on `resultText || stdout`, where `resultText` is the `result` field of the **last** `result` line only. So if Claude prints a later `result` line without the signal (for example a second turn after a background task finishes), the signal is lost and Sandcastle starts a fresh iteration. I reproduced this with a fake `claude` that prints the signal and then a second `result` line: 3 iterations, "reached 3 iteration(s) without completion signal". Resuming doesn't change the check. A resumed call always runs exactly one iteration, both in the adapter and in Sandcastle, and iterations 2 and 3 are fresh sessions with the same prompt, which matches the table.
- **Usage rules out iterations here.** The adapter already sums usage across iterations: it adds the `result` line of each one. If the counts differ, it reports "unknown" rather than a total that is too low. Claude's `result` usage is the session's running total; Issue 03's single Review Session reported 720,312 cache-read tokens. If the three sessions had been iterations of one call, the Implementer total would include session 1's total, and session 1 did all the work over about 20 minutes. 127,722 cache-read tokens fits only the short last session (it found the work done and re-ran the Gate). So the reported usage came from a separate Implementer call holding just session 3.
- **So the Issue was most likely picked again.** One Run calls the Implementer once per Issue. It calls it again with the same, non-resume prompt only when a later Run starts the Issue fresh as `ready-for-agent`. That happens when an Agent call fails without a resumable session (`recoverFromFailure` sets `ready-for-agent` and keeps a branch that has commits), or when the human resets the Issue. The Run never checked whether the branch already had work, so it started a fresh Implementer on finished work twice. This fits the rest of the evidence. There is one Gate log and one pair of "Record Issue 04's Run comments" commits, from the last Run only. A failed Agent call adds no comment and no commit, and with nothing uncommitted it makes no WIP commit either.

**Fix.** Both causes are closed off:

1. When a fresh start (not a resume) finds commits on the Issue's branch ahead of its base, the Run skips the Implementer, says so in the log and on the Issue, and goes straight to the Review Session and the Gate. The exception is a branch whose tip is the Run's own "WIP: Implementer failed" commit, since that work is known to be unfinished.
   Review Session fix: an Implementer call can also fail after committing everything, leaving nothing for that WIP commit. Unless it printed the completion signal before failing, the Run now adds an empty "WIP: Implementer failed" commit, so its partial work isn't taken for finished.
2. The Run drives the Implementer's iterations itself: each Implementer call is one Sandcastle iteration. The adapter reports whether the completion signal appeared anywhere in that iteration's stream, not only in the last `result` line. The Run starts another iteration only when it didn't, up to `maxIterations.implementer`, and sums the usage of every iteration it ran.

**Usage.** Before this change the adapter already summed usage over every Sandcastle iteration, and reported "unknown" if any iteration had no `result` line. Now the Run sums the usage of every Implementer iteration it starts, with the same "unknown" rule (`sumUsage`, moved to `src/usage.ts`). When the Implementer is skipped, no Implementer usage is reported for that Issue.

Usage: Implementer 102 input, 36,451 output, 120,504 cache creation, 4,164,332 cache read; Review Session 24 input, 10,056 output, 51,138 cache creation, 568,568 cache read.

**Review Session: Non-critical Findings**

- The `base` parameter of `implement` in src/run-workflow.ts is only used in a log message.
- test/config.test.ts and test/pull-request.test.ts now always expect maxIterations 1 for the Implementer, so nothing checks that a configured maxIterations.implementer (e.g. 5) still limits the Run's iterations.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-04-2026-12-14T14-57-49-395Z.log`).

Usage: Body writer 2 input, 1,275 output, 35,129 cache creation, 12,015 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/41
