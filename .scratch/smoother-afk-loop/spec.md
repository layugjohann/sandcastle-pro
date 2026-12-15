# Spec: Smoother install and AFK loop

Status: ready-for-agent

## Problem Statement

I used the Preset on a new project, discovered-ai-tool, and it was less smooth than on earlier projects.

- **Install is confusing.** The README makes me read a Requirements list, choose between npm (not published yet) and from-source, run `init`, and then do three manual steps by hand. Nothing checks that my machine is ready, so I find missing prerequisites (Apple's `/usr/bin/git` under Seatbelt, `gh` not logged in) partway through.
- **I keep forgetting the flow.** The flow I want is: Run 3 Issues, Land, review and merge their Pull Requests, Run 3 more. The README describes this as "The loop", but deep down the page after Commands, Config and the Issue format, and it never says how stacking changes merging. When I come back to a project I don't reread it, and nothing at the end of a Run tells me what to do next.
- **Stacking failed once.** With `"stack": "run"`, a Run built Issue 08 on the branch of Issue 04, which had already been merged and deleted. The Gate passed only because that old base had no UI. The Run also didn't notice that Issues 04 and 08 were merged, so both were marked `done` by hand.
- **GitHub setup is undocumented in practice.** Stacking needs the repo's "Automatically delete head branches" setting, which is mentioned only inside the Stacking section and which nothing checks.
- **Browsers can't start in the sandbox.** In two Issues the Implementer tried Chromium, then Firefox, then WebKit, about 8 calls each, and screenshot evidence was missing at review. Sandcastle's Seatbelt profile has a fixed list of allowed Mach-port lookups, so the Preset can't allow browsers.
- **Wasted Implementer sessions.** Issue 04 was started three times. The second and third Implementers found the work already committed, re-ran the Gate and stopped.
- **The Issue-format doc is orphaned.** `init` writes `docs/agents/sandcastle-pro-issues.md`, but nothing in the project's `CLAUDE.md` points to it, so agents read the generic tracker doc instead.
- **`land-done` exits silently.** The documented helper exits with status 1 and no output, without committing, whenever the changed Issue file that sorts last isn't `done`.

Evidence: `discovered-ai-tool/.scratch/stuck-candidates/retro-findings.md`, findings 1, 2, 7 and 8, and the retail-ops-agent Run where the `land-done` bug first appeared.

## Solution

Make the Preset tell me what to do at each point instead of relying on me to remember the README.

- **`init` checks and sets up the machine and repo.** It checks the prerequisites and names whatever is missing with its fix. It offers to set up the token, to point `CLAUDE.md` at the Issue-format doc, to turn on stacking and, with my OK, to turn on "Automatically delete head branches" on GitHub. It ends with a numbered list of whatever is still left for me to do.
- **The README leads with a Quick start and "The AFK loop".** One recommended way of working: write Issues first, then loop Run (`--count 3`) → Land (`land-done`) → Merge (bottom-up, with merge commits). Land comes right after a Run, because a Run's catch-up is what marks merged Issues `done`. Checklists for before I leave and for when I come back. From-source install moves to a Contributing section.
- **A Run ends by printing the next steps:** first `land-done` when the Run marked Issues `done`, then which Pull Requests to merge and in what order, plus any Issue that stopped and why.
- **Stacking is reliable:** the Run's catch-up step detects merged Issues even when the local branch is deleted or the Issue file differs, and a Run never stacks on a merged branch. A Run with stacking on warns when "Automatically delete head branches" is off.
- **A Run doesn't re-implement finished work.** When an Issue's branch already holds the finished work, the Run doesn't start another Implementer on it.
- **Agents stop trying to launch browsers.** The Sandbox prompt section says browsers can't launch and visual checks are left to the human.
- **`land-done` always reports what it did** and commits exactly the `done` Issues.

Land stays a manual step, run with `land-done`. Removing it (for example by having the Pull Request carry `Status: done`) was considered and rejected: `land-done` works, and the problem was remembering the flow, not the step itself.

## User Stories

### Install and `init`

1. As a new user, I want the README to open with a Quick start of a few commands, so that I can get going without reading every section first.
2. As a new user, I want from-source install moved to a Contributing section, so that I don't have to choose between two install paths before I've started.
3. As a new user, I want `init` to check my Node version, so that I learn it is too old before a Run fails.
4. As a macOS user, I want `init` to tell me when `git` on my `PATH` is Apple's `/usr/bin/git`, with the fix (`brew install git`), so that I don't discover the Seatbelt block mid-Run.
5. As a user whose repo is on GitHub, I want `init` to tell me when `gh` is missing or not logged in, with the fix, so that Pull Requests work on the first Run.
6. As a user, I want each failed prerequisite check to say what is wrong and how to fix it, so that I don't have to look anything up.
7. As a user, I want `init` to still write its files when a prerequisite is missing, so that I can fix the machine afterwards without running `init` again.
8. As a user, I want `init` to offer to run `claude setup-token` and write the token into `.sandcastle/.env`, so that I don't have to copy it by hand.
9. As a user, I want `init` never to overwrite an existing `.sandcastle/.env`, so that a token I already set is safe.
10. As a user, I want `init` to offer to add a line to the project's `CLAUDE.md` that points to the Issue-format doc, so that agents read the right format.
11. As a user, I want that `CLAUDE.md` line added only when I say yes and only if it isn't already there, so that `init` never duplicates or surprises.
12. As a user, I want the README to say `init` "never overwrites a file, and may append with your OK", so that the promise matches the behaviour.
13. As a user who turns on Pull Requests, I want `init` to then offer to turn on stacking (`"stack": "run"`), so that the recommended setup is one answer away.
14. As a user who turns on stacking, I want `init` to read the repo's "Automatically delete head branches" setting through `gh`, so that I learn whether merging bottom-up will work.
15. As a user, I want `init` to ask before changing that GitHub setting, naming the repo, with "no" as the default, so that nothing changes on GitHub without my say.
16. As a user who isn't a repo admin, I want `init` to print the manual path (Settings → General → Pull Requests) when the change fails, so that I can ask someone who can.
17. As a user, I want `init` to end with a numbered "Next steps" list containing only what is still left (token, Coding Standards, first Issues, the `land-done` install), so that I know exactly what remains.
18. As a user running `init --non-interactive`, I want no questions and no changes on GitHub, only the checks and the "Next steps" list, so that scripted setups stay safe.

### The AFK loop in the README

19. As a returning user, I want a section called "The AFK loop" right after Quick start, so that I find the flow without scrolling.
20. As a user, I want the loop shown as three steps (Run `--count 3`, Land, Merge), so that I can remember it at a glance.
21. As a user, I want writing and pushing Issues described as the step before the loop, so that the loop itself is only Run, Land, Merge.
22. As a user, I want a "Before you leave" checklist (on `main`, clean tree, Issues committed and pushed, token in `.env`, delete-head-branches on), so that a Run doesn't fail while I'm away.
23. As a user, I want a "When you're back" checklist (read the Run's summary, handle `ready-for-human`, `paused` and `needs-info`), so that I know what to look at first.
24. As a user, I want the Merge step to say "bottom-up, with merge commits", and why squash merges break a Stack, so that I don't break the Stack by merging out of order.
25. As a user, I want installing `land-done` described as a one-time setup step, so that the loop's Land step is a single command.
26. As a user, I want the warning "don't commit `awaiting-merge` files after you merge" kept under the Land step, so that my `main` doesn't diverge from GitHub's.
27. As a user, I want the README to recommend `"stack": "run"` as the one way of working, so that I don't have to pick between settings.
28. As a user, I want the AFK loop to link to the detailed Stacking and `land-done` sections instead of repeating them, so that the loop stays short.

### End of a Run

29. As a user back at my desk, I want the Run to end with a "Next steps" block, so that I don't need the README to know what to do.
30. As a user, I want it to list the open Pull Requests to merge in order, bottom of the Stack first, so that I merge them correctly.
31. As a user without stacking, I want the list in Issue order, without the bottom-up wording, so that the advice fits my setup.
32. As a user, I want it to tell me to run `land-done` first when there is anything to Land, so that I don't forget Land.
33. As a user, I want it to name each Issue that stopped (`ready-for-human`, `paused`, `needs-info`) with what to do about it, so that I can unblock it.
34. As a user, I want "Nothing to do" followed by the Land reminder when the Run only caught up, so that the last batch still gets Landed.

### Stacking reliability

35. As a user with `"stack": "run"`, I want the catch-up step to mark an Issue `done` when its Pull Request is merged even though I deleted its local branch, so that the Run doesn't treat it as unmerged.
36. As a user, I want the catch-up step to recognise a merged Issue whose Issue file on the target branch differs from the branch's copy, so that such Issues don't need marking by hand.
37. As a user, I want a Run never to stack an Issue on a branch whose Pull Request is merged or closed, so that the Gate always tests against real unmerged work.
38. As a user, I want the Run to warn, naming the Issue and the reason, whenever it can't decide whether a Pull Request is merged, so that the problem isn't silent.
39. As a user with stacking on, I want a Run to warn at start when "Automatically delete head branches" is off, so that I fix it before merging.
40. As a user, I want a Run never to change GitHub settings itself, so that changes to GitHub only happen during `init`, with my OK.

### Finished work isn't re-implemented

41. As a user on Claude Pro, I want a Run not to start an Implementer on an Issue whose branch already holds the finished work, so that I don't spend my usage window twice.
42. As a user, I want to know why Issue 04 was picked again, so that the fix addresses the cause and not just the symptom.

### The sandbox and browsers

43. As a user, I want the Implementer and Review Session told that browsers can't launch in the native sandbox, so that they don't spend about 8 calls trying Chromium, Firefox and WebKit.
44. As a user, I want them told to leave screenshot and visual checks to the human and say so in their comment, so that missing evidence is visible at review.
45. As a user, I want the README to explain that the Gate runs on the host, so a project can put screenshots in its Gate, so that I have a way to get screenshots automatically.

### `land-done`

46. As a user, I want `land-done` to commit only the `done` Issues even when a non-`done` Issue sorts last, so that it never exits silently.
47. As a user, I want "Mark Issue NN as done" for one Issue and "Mark Issues NN, MM as done" for several, so that the message matches the repo's convention.
48. As a user, I want "no done Issues to commit" and exit 0 when there is nothing to Land, so that an empty Land isn't an error.
49. As a user, I want `land-done` to refuse, with a message, when I'm not on the default branch, so that I never Land onto an Issue branch.
50. As a user whose push is rejected because the remote moved on, I want to be told that the commit was made and to run `git pull --rebase` then `git push`, so that I can recover without losing the commit.

## Implementation Decisions

- **One host seam for `init`.** `initProject` replaces its `ghAuthenticated` dependency with a single injected host dependency. It answers: Node version, the path of `git` on `PATH`, whether `gh` is logged in, the repo's delete-head-branches setting (read and set), and running `claude setup-token`. Production uses real commands; tests pass a fake.
- **Prerequisite checks never stop `init`.** They report each failure with its fix, `init` still writes its files, and every check still unresolved appears in the final "Next steps" list.
- **Offers in `init`, in order:** Pull Requests (existing), then stacking (only when Pull Requests are turned on), then the delete-head-branches change (only when stacking is turned on and the setting is off), then the token (only when `.sandcastle/.env` doesn't exist), then the `CLAUDE.md` pointer (only when `CLAUDE.md` exists and lacks it). Each offer defaults to no. Under `--non-interactive`, none is asked or applied.
- **`init`'s write promise becomes "never overwrites; may append with your OK".** Appending the `CLAUDE.md` pointer is the only append.
- **The GitHub setting changes only in `init`.** The change is made through `gh api` on the repo's delete-branch-on-merge field. On failure, `init` prints the manual Settings path. A Run only reads the setting and warns.
- **`Publisher` gains one read-only method** that reports whether the repo deletes head branches on merge. The Run calls it at start only when stacking is on. If the answer is unknown (for example `gh` fails), the Run warns and continues.
- **"Next steps" is built from the Run's result.** The Run's end-of-Run output derives it from the `RunResult` (which Issues are `awaiting-merge` with their Pull Request URLs, which stopped, and why) and the `stack` setting, and prints it through the existing `log`. With stacking on, Pull Requests are listed bottom of the Stack first.
- **Catch-up detection is fixed at the cause.** First diagnose why Issues 04 and 08 weren't recognised as merged, then fix it. The Pull Request's merged state on GitHub is the authority, whether or not the local branch exists. Choosing the top of the Stack must ignore any Issue whose Pull Request is merged or closed.
- **Already-done detection is diagnosed first.** Before choosing the behaviour, find out why Issue 04 was picked again (its status most likely never left `ready-for-agent`). The probable behaviour: when an Issue's branch already has commits ahead of its base, skip the Implementer and go straight to the Review Session and the Gate.
- **The browser rule extends the existing Sandbox section.** It goes in the native-sandbox section of both the Implementer and Review Session prompts, keeps the section short, and is phrased positively: leave visual checks to the human and say so. No change to the sandbox itself, because the Seatbelt profile belongs to Sandcastle and ADR 0001 rules out forking it.
- **`land-done` stays a documented shell script in the README.** It is not a Preset command. Fix the loop so a non-matching file doesn't fail it under `set -e`, use the singular or plural commit message, and print the recovery steps when `git push` fails. It never pulls or rebases on its own.
- **README structure:** Requirements, Quick start, The AFK loop, then Commands, Config, Issues, Stacking, the `land-done` details, and finally Contributing (from-source install, update, uninstall).
- **Glossary:** "Land" is defined in `GLOSSARY.md`. "The AFK loop" is only a README heading, not a glossary term; the glossary's "avoid loop" applies to naming a Run.

## Testing Decisions

- **Only test external behaviour:** the files `init` writes, the questions it asks, what it logs and what it asks the host to do; the Issue statuses, branches and log lines a Run produces; what `land-done` commits and prints. Never assert on private helpers.
- **`initProject`:** add cases to the existing `init` tests, using a fake host and scripted answers. Cover:
  - each prerequisite failing, and all passing;
  - each offer accepted and declined;
  - the delete-head-branches change succeeding and failing;
  - an existing `.env` and an existing `CLAUDE.md` pointer left alone;
  - `--non-interactive` asking nothing and changing nothing;
  - the "Next steps" list listing only what is left.
- **`runWorkflow`:** add cases to the existing Run and stacking tests, which use real temp git repos with a fake agent and a fake `Publisher`. Cover:
  - Issues 04 and 08 replayed as catch-up cases (merged Pull Request with the local branch deleted; merged Pull Request whose Issue file differs);
  - never stacking on a merged branch;
  - already-done detection;
  - the delete-head-branches warning, when on, off and unknown;
  - the "Next steps" output, with and without stacking, with stopped Issues, and for "Nothing to do".
- **Prompts:** assert on the prompts the fake agent receives, the way the Issue 18 and 19 prompt tests do. Match the key rules, not exact phrases.
- **The README's `land-done` script:** a new test extracts the script from the README and runs it in a temp repo with a local bare `origin`. Cases:
  - `done` Issues sorting before non-`done` ones: only the `done` files are committed and pushed;
  - one `done` Issue: singular message;
  - no `done` Issues: prints "no done Issues to commit" and exits 0;
  - not on the default branch: exits 1 with its message;
  - push rejected: prints the recovery.
- **README prose** (Quick start, The AFK loop, checklists) is reviewed, not tested.

## Out of Scope

- Publishing to npm: Issue 17 in `.scratch/sandcastle-pro/` stays `ready-for-human`.
- Removing Land or having a Run commit to the target branch.
- Allowing browsers in the native sandbox: this would need a change in Sandcastle.
- discovered-ai-tool's own retro findings: no pull-request CI (3), the glossary-word test (4), boundary checks (5), repeated review findings (6), oversized Issues (7b). They belong to that project's version 2.
- A Run changing any GitHub setting.

## Further Notes

- The `land-done` bug report with its cause and fix is in `.scratch/land-done-silent-exit/prompt.md`. Delete that folder once its Issue is written.
- discovered-ai-tool had "Automatically delete head branches" on, and all its Pull Requests targeted `main`, so GitHub retargeting was not the cause of finding 2. The catch-up bug was.
- The token offer touches the user's credentials flow, so its Issue is `ready-for-human`. All other Issues are `ready-for-agent`, except the already-done detection, which starts as `needs-triage` until diagnosed.
