# 04: A Run doesn't re-implement finished work

Status: ready-for-agent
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

- [ ] The cause is written under `## Comments` before the fix.
- [ ] When the Implementer prints the completion signal, no further Implementer iteration starts for that Issue.
- [ ] Implementer usage reported for an Issue covers every iteration it ran. If it already does, say so in `## Comments`.
- [ ] If the cause turns out to be "the Issue was picked again", not iterations: when an Issue's branch already has commits ahead of its base, the Run skips the Implementer and goes straight to the Review Session and the Gate.
- [ ] A regression test, using the fake agent in the existing Run tests, shows the Implementer isn't called again after it reports completion.
- [ ] `npm run check` passes.

## Comments
