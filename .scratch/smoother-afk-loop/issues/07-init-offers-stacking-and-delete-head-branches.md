# 07: `init` offers stacking and the delete-head-branches setting

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/46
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

Usage: Implementer 24 input, 11,471 output, 54,338 cache creation, 586,032 cache read; Review Session unknown.

Usage: Implementer 12 input, 1,796 output, 25,087 cache creation, 173,204 cache read; Review Session 10 input, 3,687 output, 38,585 cache creation, 190,738 cache read.

**Review Session: Non-critical Findings**

- systemHost.deletesHeadBranches (src/host.ts) repeats the JSON parsing and on/off/unknown mapping in the GitHub Publisher's deletesHeadBranches, and turnOnDeleteHeadBranches repeats the stderr extraction in publisher.ts's run(); they could share a helper.
- When the delete-head-branches setting can't be read ('unknown'), init doesn't offer to change it and only lists the manual step in Next steps. Reasonable, but the Issue doesn't specify this case; it is a choice the Implementer made.
- The non-interactive test can't reach the stacking path, because Pull Requests are never on without questions, so it only checks the guard and not the stacking code itself.
- The --non-interactive help text in src/cli.ts wasn't updated to say it changes nothing on GitHub, unlike the README table.
- `gitHubRepo!` in initProject relies on pullRequest implying onGitHub; narrowing the type would avoid the non-null assertion.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-07-2026-12-15T10-48-52-741Z.log`).

Usage: Body writer 2 input, 1,363 output, 31,345 cache creation, 12,013 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/46
