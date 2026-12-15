# 11: The README gets a Quick start and "The AFK loop"

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/48
Blocked by: 01, 03, 05, 06, 07, 09

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 1–2, 19–28)

**What to build:** The README's flow ("The loop") sits below Commands, Config and the Issue format, and it doesn't say how stacking changes merging, so a returning user forgets it. Restructure the README around one recommended way of working: write Issues first, then loop Run (`--count 3`) → Land (`land-done`) → Merge (bottom-up, with merge commits). Land comes right after a Run, because the Run's catch-up step is what marks merged Issues `done`. Use the glossary's terms. "Land" is defined in `GLOSSARY.md`. "The AFK loop" is only a heading, not a glossary term.

- [x] Order: Requirements, Quick start, The AFK loop, Commands, Config, Issues, Stacking, the `land-done` details, and Contributing (from-source install, update, uninstall) at the end.
- [x] Quick start is a few commands: install, `init` (which now checks prerequisites and offers the setup steps), then "follow `init`'s Next steps".
- [x] "The AFK loop" shows three steps: 1. Run `sandcastle-pro run --count 3` (it first marks the Issues you merged since the last Run `done`). 2. Land: `land-done` commits those `done` Issues. 3. Merge: review the new Pull Requests and merge them bottom-up, with merge commits. Then back to 1. It says plainly that `land-done` straight after merging finds nothing, because nothing is `done` until the next Run. Writing and pushing Issues is described as the step before the loop.
- [x] A "Before you leave" checklist: on the target branch, clean working tree, Issues committed and pushed, token in `.sandcastle/.env`, "Automatically delete head branches" on.
- [x] A "When you're back" checklist: read the Run's "Next steps" block, then handle `ready-for-human`, `paused` and `needs-info` Issues.
- [x] The Merge step says why: bottom-up so GitHub retargets each next Pull Request, and merge commits because squash merges break a Stack.
- [x] The Land step keeps the warning not to commit `awaiting-merge` files, and says how to Land the last batch: after merging it, run once more (it catches up and prints "Nothing to do."), then `land-done`.
- [x] Installing `land-done` is a one-time setup step that links to the `land-done` section.
- [x] Config and Stacking recommend `"stack": "run"` as the one way of working.
- [x] The loop links to the Stacking and `land-done` sections instead of repeating them.
- [x] The token step is described as `init` offering it, if Issue 10 is `done`, or as the manual `claude setup-token` step otherwise.
- [x] `npm run check` passes. That includes the `land-done` README test from Issue 01, so the script block must stay extractable.

## Comments

- The token step is the manual `claude setup-token` step, because Issue 10 is still `ready-for-agent`.
- The `### Optional helper: \`land-done\`` heading is kept as it was, now under a new `## Landing` section, so `init`'s link (`#optional-helper-land-done`) and the README script test still work.
- The "Set up a project" details moved under Commands as `### init`, and the Run's details as `### run`.

Usage: Implementer 24 input, 12,244 output, 38,921 cache creation, 455,778 cache read; Review Session 16 input, 3,690 output, 39,597 cache creation, 349,323 cache read.

**Review Session: Non-critical Findings**

- The sentence about linked versus npm installs (`sandcastle-pro ...` vs `npx sandcastle-pro ...`) under Commands repeats the note at the top of Quick start.

**Review Session: Spec disagreement (not acted on)**

- The Spec (Solution section and user story 20) gives the loop as Run → Merge → Land, but the Issue changes it to Run → Land → Merge, because the Run's catch-up step is what marks merged Issues done. The README follows the Issue. The Spec should be updated to match.

**Implementer skipped**: issue/11-readme-quick-start-and-afk-loop already has 3 commits ahead of main, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 14 input, 2,821 output, 37,344 cache creation, 287,398 cache read.

**Review Session: Non-critical Findings**

- The sentence about linked versus npm installs (`sandcastle-pro ...` vs `npx sandcastle-pro ...`) under Commands repeats the note at the top of Quick start.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-11-2026-12-15T17-04-15-214Z.log`).

Usage: Body writer 2 input, 1,081 output, 31,312 cache creation, 12,013 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/48
