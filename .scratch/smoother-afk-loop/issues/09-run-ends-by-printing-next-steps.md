# 09: A Run ends by printing next steps

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/44
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 29–34)

**What to build:** The user works in an AFK loop: Run 3 Issues, Land with `land-done`, review and merge the Pull Requests, then Run again. Land comes right after a Run, because a Run's catch-up step is what marks merged Issues `done` in the working copy; running `land-done` straight after merging finds nothing to commit. They forget the steps when they come back. End every Run with a "Next steps" block, built from the Run's result and the `stack` setting, so the output says what to do without the README.

- [x] After the per-Issue usage, the Run prints "Next steps" through the existing `log`.
- [x] It lists every Issue that is `awaiting-merge` with its Pull Request URL. With stacking on, the list starts at the bottom of the Stack and says "merge from the bottom up, with merge commits". With stacking off, it is in Issue order, without that wording.
- [x] It names each Issue that stopped, with its status and what to do: `ready-for-human` ("fix by hand, or edit the Issue and set `ready-for-agent`"), `paused` ("run again after the usage window resets"), or `needs-info` ("fix the Spec or the Issue").
- [x] When the Run marked any Issue `done` in the working copy, the block starts with "First run `land-done`", naming those Issues. Publishing a Pull Request alone never adds this line.
- [x] When any Pull Request is listed, the block ends by saying the next Run will mark them `done` once merged, followed by another `land-done`.
- [x] A Run that only catches up prints "Nothing to do.", followed by the `land-done` reminder when anything was marked `done`.
- [x] Without `pullRequest`, it lists the branches to merge in place of Pull Request URLs.
- [x] Tests in the existing Run tests assert on the logged lines for: stacking on, stacking off, a stopped Issue, catch-up only, and no `pullRequest`.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 44 input, 17,008 output, 92,525 cache creation, 1,147,936 cache read; Review Session 10 input, 4,093 output, 38,468 cache creation, 190,122 cache read.

**Review Session: Non-critical Findings**

- An Issue left awaiting-merge because its Pull Request is already merged (into its Base Issue's branch, or merged when the catch-up could not pull it) is still listed under 'Merge these Pull Requests', which tells the human to merge an already-merged Pull Request. The Run warns about it just above, and the Issue asks for every awaiting-merge Issue to be listed, but the list could leave out or annotate the Issues in `unstackable`.
- src/next-steps.ts: `which` is computed even when `done` is empty, producing an unused 'Issues ' string; build it only where it is used.
- When no Issue is ready, the Run logs 'No Issue is ready for an agent. Nothing to do.' and then the Next steps block repeats '- Nothing to do.'; the duplication could be avoided.
- src/index.ts exports formatNextSteps, NextStepsInput and StoppedIssue as public API though only runWorkflow uses them; exporting them widens the package surface without a caller.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-09-2026-12-14T19-04-20-344Z.log`).

Usage: Body writer 2 input, 1,331 output, 30,488 cache creation, 12,015 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/44
