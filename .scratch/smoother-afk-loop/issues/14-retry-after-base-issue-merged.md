# 14: A Stacked Issue can be retried after its Base Issue is merged

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/53
Blocked by: None
Stacked on: issue/16-next-steps-wording-and-needs-info-threshold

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

Usage: Implementer 64 input, 20,307 output, 86,067 cache creation, 2,308,971 cache read; Review Session 14 input, 6,370 output, 51,833 cache creation, 317,280 cache read.

**Review Session: Non-critical Findings**

- isBaseIssueMerged in src/run-workflow.ts silently discards an error reading the Pull Request's state (`catch { return false; }`). The Preset Coding Standards ask for errors to be handled with a message, so it should at least log a warning, as markMergedIssuesDone does.
- isBaseIssueMerged repeats the merge check in markMergedIssuesDone (Pull Request MERGED into the target branch, or isMerged on the branch without a Pull Request); one shared helper would serve both.
- checkRecordedBase does three jobs: the 'Base Issue merged' restart, the wording of the 'base moved' message and the 'base moved' outcome. It could be split along those lines.
- When the Base Issue's Pull Request was squash-merged, the restarted Issue's leftover branch still carries the Base Issue's original commits, so the Review Session's diff against the target branch would include that work again. The new regression test only covers an ordinary merge.

**Review Session: Spec disagreement (not acted on)**

- Issue 14's first checkbox says a merged Base Issue always means removing the `Stacked on:` line and starting the Issue. The Implementer does that only when nothing is awaiting merge; otherwise the Issue still goes to ready-for-human, because starting it from the target branch while another Issue is the top would make a second top, which ADR 0005 forbids. Following the ADR seems right, but the Issue's wording should be updated to match.

**Implementer skipped**: issue/14-retry-after-base-issue-merged already has 1 commit ahead of issue/16-next-steps-wording-and-needs-info-threshold, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 12 input, 5,157 output, 34,281 cache creation, 217,042 cache read.

**Review Session: Non-critical Findings**

- When the Base Issue's Pull Request was squash-merged, the restarted Issue reuses its leftover branch, which still carries the Base Issue's original commits. The Review Session's diff and the Pull Request against the target branch would include that work again. The regression test only covers an ordinary merge commit.
- isBaseIssueMerged in src/run-workflow.ts hides an error reading the Pull Request's state (`catch { return false; }`) without logging a warning, against the Preset Coding Standard on handling errors.
- isBaseIssueMerged repeats the merge check in markMergedIssuesDone (Pull Request MERGED into the target branch, or isMerged on the branch without a Pull Request); one shared helper would serve both.
- checkRecordedBase does three jobs (the 'Base Issue merged' restart, the wording of the 'base moved' message, and the 'base moved' outcome) and could be split along those lines.

**Review Session: Spec disagreement (not acted on)**

- Issue 14's original first checkbox says a merged Base Issue always means removing the `Stacked on:` line and starting the Issue. The Implementer does that only when nothing is awaiting merge, because otherwise there would be a second top, which ADR 0005 forbids, and reworded the checkbox to match. Following the ADR seems right, but the human should confirm the rewording.

**Human, 2026-12-19: first checkbox reworded.** The Implementer followed ADR 0005 and the Review Session flagged the old wording as a Spec disagreement. The human reworded the first checkbox to match and confirmed the rewording: a merged Base Issue restarts the Issue from the target branch only when nothing else is `awaiting-merge`; otherwise it goes to `ready-for-human`. This is not a Spec disagreement.

**Implementer skipped**: issue/14-retry-after-base-issue-merged already has 2 commits ahead of issue/16-next-steps-wording-and-needs-info-threshold, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 10 input, 3,669 output, 31,201 cache creation, 170,315 cache read.

**Review Session: Non-critical Findings**

- When the Base Issue's Pull Request was squash-merged, the restarted Issue reuses its leftover branch, which still carries the Base Issue's original commits, so the Review Session's diff and the Pull Request against the target branch would include that work again. The regression test only covers an ordinary merge commit.
- isBaseIssueMerged in src/run-workflow.ts swallows an error reading the Pull Request's state (`catch { return false; }`) without logging a warning, against the Preset Coding Standard on handling errors.
- isBaseIssueMerged repeats the merge check in markMergedIssuesDone (Pull Request MERGED into the target branch, or isMerged on the branch without a Pull Request); one shared helper would serve both.
- checkRecordedBase does three jobs (the 'Base Issue merged' restart, the wording of the 'base moved' message, and the 'base moved' outcome) and could be split along those lines.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-14-2026-12-19T10-10-49-808Z.log`).

Usage: Body writer 2 input, 1,557 output, 29,920 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/53

Stacked on Base Issue 16: this Pull Request targets `issue/16-next-steps-wording-and-needs-info-threshold`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/52. Merge that Pull Request first.
