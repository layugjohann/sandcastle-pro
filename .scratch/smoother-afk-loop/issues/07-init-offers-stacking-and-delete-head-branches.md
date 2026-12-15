# 07: `init` offers stacking and the delete-head-branches setting

Status: ready-for-agent
Blocked by: 03, 05

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 13–16, 18)

**What to build:** Stacking needs GitHub's "Automatically delete head branches" setting (Settings → General → Pull Requests). When you merge the bottom Pull Request, GitHub deletes its branch and retargets the next Pull Request to the target branch. Today this is only mentioned inside the README's Stacking section, and nothing checks it. Have `init` offer the recommended setup and, with your permission, turn the setting on.

This is blocked by 03 because `init` should recommend `"stack": "run"` only once the catch-up step reliably detects merged Issues.

- [x] After the user turns on Pull Requests in `init`, `init` offers to turn on stacking (`"stack": "run"`). The default is no. On yes, the config gets `"stack": "run"`.
- [x] With stacking turned on, `init` reads the repo's delete-head-branches setting through the host dependency (`gh`).
- [x] When the setting is off, `init` asks "Turn on 'Automatically delete head branches' on <owner>/<repo>?", naming the repo. The default is no. Only on yes does it change the setting through `gh api` (the repo's `delete_branch_on_merge` field).
- [x] When the change fails (for example, the user isn't a repo admin), `init` prints the manual path and adds it to the "Next steps" list. When the user says no, it goes into "Next steps" as well.
- [x] When the setting is already on, nothing is asked.
- [x] With `--non-interactive`, nothing is asked or changed on GitHub.
- [x] Tests, using the fake host, cover: stacking accepted and declined; the setting already on; turned on; declined; the change failing; and non-interactive.
- [x] `npm run check` passes.

## Comments
