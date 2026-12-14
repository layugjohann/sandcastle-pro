# 11: The README gets a Quick start and "The AFK loop"

Status: ready-for-agent
Blocked by: 01, 03, 05, 06, 07, 09

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 1–2, 19–28)

**What to build:** The README's flow ("The loop") sits below Commands, Config and the Issue format, and it doesn't say how stacking changes merging, so a returning user forgets it. Restructure the README around one recommended way of working: write Issues first, then loop Run (`--count 3`) → Land (`land-done`) → Merge (bottom-up, with merge commits). Land comes right after a Run, because the Run's catch-up step is what marks merged Issues `done`. Use the glossary's terms. "Land" is defined in `GLOSSARY.md`. "The AFK loop" is only a heading, not a glossary term.

- [ ] Order: Requirements, Quick start, The AFK loop, Commands, Config, Issues, Stacking, the `land-done` details, and Contributing (from-source install, update, uninstall) at the end.
- [ ] Quick start is a few commands: install, `init` (which now checks prerequisites and offers the setup steps), then "follow `init`'s Next steps".
- [ ] "The AFK loop" shows three steps: 1. Run `sandcastle-pro run --count 3` (it first marks the Issues you merged since the last Run `done`). 2. Land: `land-done` commits those `done` Issues. 3. Merge: review the new Pull Requests and merge them bottom-up, with merge commits. Then back to 1. It says plainly that `land-done` straight after merging finds nothing, because nothing is `done` until the next Run. Writing and pushing Issues is described as the step before the loop.
- [ ] A "Before you leave" checklist: on the target branch, clean working tree, Issues committed and pushed, token in `.sandcastle/.env`, "Automatically delete head branches" on.
- [ ] A "When you're back" checklist: read the Run's "Next steps" block, then handle `ready-for-human`, `paused` and `needs-info` Issues.
- [ ] The Merge step says why: bottom-up so GitHub retargets each next Pull Request, and merge commits because squash merges break a Stack.
- [ ] The Land step keeps the warning not to commit `awaiting-merge` files, and says how to Land the last batch: after merging it, run once more (it catches up and prints "Nothing to do."), then `land-done`.
- [ ] Installing `land-done` is a one-time setup step that links to the `land-done` section.
- [ ] Config and Stacking recommend `"stack": "run"` as the one way of working.
- [ ] The loop links to the Stacking and `land-done` sections instead of repeating them.
- [ ] The token step is described as `init` offering it, if Issue 10 is `done`, or as the manual `claude setup-token` step otherwise.
- [ ] `npm run check` passes. That includes the `land-done` README test from Issue 01, so the script block must stay extractable.

## Comments
