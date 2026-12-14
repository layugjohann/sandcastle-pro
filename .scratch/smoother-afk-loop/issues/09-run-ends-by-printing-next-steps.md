# 09: A Run ends by printing next steps

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 29–34)

**What to build:** The user works in an AFK loop: Run 3 Issues, Land with `land-done`, review and merge the Pull Requests, then Run again. Land comes right after a Run, because a Run's catch-up step is what marks merged Issues `done` in the working copy; running `land-done` straight after merging finds nothing to commit. They forget the steps when they come back. End every Run with a "Next steps" block, built from the Run's result and the `stack` setting, so the output says what to do without the README.

- [ ] After the per-Issue usage, the Run prints "Next steps" through the existing `log`.
- [ ] It lists every Issue that is `awaiting-merge` with its Pull Request URL. With stacking on, the list starts at the bottom of the Stack and says "merge from the bottom up, with merge commits". With stacking off, it is in Issue order, without that wording.
- [ ] It names each Issue that stopped, with its status and what to do: `ready-for-human` ("fix by hand, or edit the Issue and set `ready-for-agent`"), `paused` ("run again after the usage window resets"), or `needs-info` ("fix the Spec or the Issue").
- [ ] When the Run marked any Issue `done` in the working copy, the block starts with "First run `land-done`", naming those Issues. Publishing a Pull Request alone never adds this line.
- [ ] When any Pull Request is listed, the block ends by saying the next Run will mark them `done` once merged, followed by another `land-done`.
- [ ] A Run that only catches up prints "Nothing to do.", followed by the `land-done` reminder when anything was marked `done`.
- [ ] Without `pullRequest`, it lists the branches to merge in place of Pull Request URLs.
- [ ] Tests in the existing Run tests assert on the logged lines for: stacking on, stacking off, a stopped Issue, catch-up only, and no `pullRequest`.
- [ ] `npm run check` passes.

## Comments
