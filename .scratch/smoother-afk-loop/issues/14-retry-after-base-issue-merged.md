# 14: A Stacked Issue can be retried after its Base Issue is merged

Status: ready-for-agent
Blocked by: None

Spec: none. Found in the mock AFK loop test of 2026-12-16 (throwaway repo `afk-loop-mock`).

**What to build:** With `"stack": "run"`, an Issue stacked on a Base Issue can go to `needs-info` or `ready-for-human`. If that Base Issue's Pull Request is then merged into the target branch, setting the stacked Issue back to `ready-for-agent` is enough to retry it. There's no hidden extra step.

**Evidence:**

- Issue 03 was stacked on `issue/02-truncate`, and the Review Session sent it to `needs-info`. The Next steps said "fix the Spec or the Issue". The human fixed the Spec and set `ready-for-agent`.
- Meanwhile Pull Requests 01 and 02 were merged, and GitHub deleted `issue/02-truncate`. The next Run printed "Issue 03 is stacked on issue/02-truncate, but the top of the Stack is now main, so it goes to ready-for-human". It did no work, printed a usage line that read just "Issue 03: Usage: .", and exited with code 1.
- The Next steps only said "fix by hand, or edit the Issue and set `ready-for-agent`", which is what the human had just done. The real way out, removing the `Stacked on:` line, was only in the comment inside the Issue file.
- After the line was removed by hand, the next Run reused the leftover branch, skipped the Implementer, and published a Pull Request against `main` with no problem.

- [x] When an Issue's recorded Base Issue is `done`, or its Pull Request is merged into the target branch, and nothing else is `awaiting-merge`, the Run removes the `Stacked on:` line, comments why, and starts the Issue from the target branch. When another Issue is the top of the Stack, starting it from the target branch would make a second top, which ADR 0005 forbids: the Issue still goes to `ready-for-human`, and its Next steps line says how to put it back on the Stack. The "base moved" check still applies when the recorded Base Issue is unmerged and no longer the top.
- [x] When an Issue does go to `ready-for-human` for "base moved", its Next steps line names the way out from the Issue's comment (for example "remove the `Stacked on:` line, then set `ready-for-agent`"), not only the generic advice.
- [x] An Issue the Run never worked on prints no usage line, or prints "no usage", never "Usage: .".
- [x] "base moved" doesn't make the Run exit 1 on its own. The README says exit 1 means a Gate failure or an unfixed Critical Finding. Either make this case exit 0, or update the README to say which cases exit 1.
- [x] Regression tests in the existing stacking tests: a `ready-for-agent` Issue whose Base Issue's Pull Request is merged starts from the target branch; one whose Base Issue is unmerged and not the top still goes to `ready-for-human`.
- [x] `npm run check` passes.

## Comments

**Implementer note**: when the recorded Base Issue is merged but another Issue is now the top of the Stack, the Run still sends the Issue to `ready-for-human` (the comment says the Base Issue's work is already on the target branch). Starting it from the target branch then would leave two tops, and the next Run would start nothing. Only when nothing is awaiting merge does the Run drop the `Stacked on:` line and start it. `mergeIssueFile` now also drops a leftover `Stacked on:` line from the branch's copy when the working copy has none, so the Pull Request's Issue file matches. `base-missing` and `review-failed` still exit 1, and the README now lists them.

**Human, 2026-12-19: first checkbox reworded.** The Implementer followed ADR 0005 and the Review Session flagged the old wording as a Spec disagreement. The human reworded the first checkbox to match and confirmed the rewording: a merged Base Issue restarts the Issue from the target branch only when nothing else is `awaiting-merge`; otherwise it goes to `ready-for-human`. This is not a Spec disagreement.
