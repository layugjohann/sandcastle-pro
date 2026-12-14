# 03: The catch-up step detects merged Issues, and a Run never stacks on a merged branch

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 35–38)

**What to build:** On discovered-ai-tool, with `"stack": "run"` and `"pullRequest": true`, a Run missed two merged Pull Requests. It then built a new Issue on a branch that was already merged and deleted. Diagnose this against the evidence below, write the cause under `## Comments`, then fix it.

**Evidence** (from the discovered-ai-tool repo, which the sandbox can't read):

- **Issue 04.** Its Pull Request (#4, head `issue/04-fixtures-and-evidence`, base `main`) was merged on GitHub at 2026-12-12T12:43:36Z. The repo has "Automatically delete head branches" on, so GitHub deleted the remote branch, and the user had also deleted the local branch. The next Run, at about 13:41Z on 2026-12-12, didn't mark 04 `done`. It still treated 04 as `awaiting-merge` and as the top of the Stack, and started Issue 08 as a Stacked Issue on `issue/04-fixtures-and-evidence`. Issue 08's Gate passed only because that old base had no UI. Then `gh pr create` failed with "Head sha can't be blank, Base sha can't be blank, No commits between issue/04-fixtures-and-evidence and issue/08-core-messages-and-email-cap, Base ref must be a branch". The user's note on Issue 04: "the Run could not detect it because the local branch had been deleted."
- **Issue 08.** Its branch was fixed by hand: `main` merged in, plus a code fix. It was published as Pull Request #7 (base `main`) and merged at 2026-12-12T14:16:35Z. The user's note: "the Run could not detect it because this file on `main` differs from the branch tip."
- **Probable cause, to confirm.** Issue 16 (`.scratch/sandcastle-pro/issues/16-…`) made the catch-up step check that the working copy's Issue file matches the file at the tip of the Issue branch, and leave the Issue `awaiting-merge` with a warning when it doesn't. With the local branch deleted (04) or the file changed by hand (08), that check fails, so a merged Issue stays `awaiting-merge`, and with `"run"` it can become the top of the Stack.

- [ ] The cause is written under `## Comments` before the fix.
- [ ] An Issue whose Pull Request is merged into the target branch is marked `done` when its local branch no longer exists.
- [ ] An Issue whose Pull Request is merged is marked `done` when its Issue file on the target branch differs from the branch's copy. The merged state on GitHub is the authority. Other uncommitted changes in the working copy are still never touched.
- [ ] Choosing the top of the Stack never picks an Issue whose Pull Request is merged or closed.
- [ ] When the Run can't tell whether a Pull Request is merged (for example, `gh` fails), it warns, naming the Issue and the reason, and doesn't stack on that Issue.
- [ ] Regression tests in the existing Run and stacking tests replay both cases above with a fake `Publisher` and real temp git repos.
- [ ] `npm run check` passes.

## Comments
