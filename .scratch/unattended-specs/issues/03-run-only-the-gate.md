# 03: Run only the Gate

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/61
Blocked by: None

Spec: `.scratch/unattended-specs/spec.md` (stories 7, 8)

**What to build:** `sandcastle-pro gate` runs the project's configured Gate commands on what is checked out, using the same code as the Gate in a Run. It needs no Issue, agent or token.

- [x] It runs the commands in the configured order, in the root of the current checkout, and stops at the first failure.
- [x] It exits 0 when every command passed, and 1 when one failed. Then the last lines printed name the command that failed.
- [x] A missing or invalid config gives the same message as in a Run, and an exit code other than 0 and 1, so that a caller can tell it from a failing Gate.
- [x] The full output is saved with the other Gate logs, and the path of the log is printed.
- [x] With uncommitted changes in the checkout, it says so and runs anyway.
- [x] It changes no Issue file, commits nothing and pushes nothing.
- [x] The usage text and the README describe the command.
- [x] Tests cover a passing Gate, a failing one, a missing config and uncommitted changes.

## Comments

Usage: Implementer 50 input, 11,910 output, 49,944 cache creation, 1,155,631 cache read; Review Session 12 input, 3,034 output, 27,256 cache creation, 197,484 cache read.

**Review Session: Non-critical Findings**

- `gate` prints the commands' output only after the whole Gate finishes, not as each command runs, so a long `npm ci` shows nothing for a while.
- Run from a linked worktree, `gate` writes its log under that worktree's `.sandcastle/logs/`, while a Run writes its Gate logs under the main checkout's. Arguably not 'with the other Gate logs' in that case.
- When `.sandcastle/logs/` is not git-ignored (a project that didn't run `init`), the logs from earlier `gate` runs make the next one report uncommitted changes.

**Gate failed** (log: `.sandcastle/logs/gate-03-2026-12-29T05-51-52-288Z.log`)

```
$ npm ci --no-audit --no-fund

added 61 packages in 1s
(exit code 0)
$ npm run typecheck

> sandcastle-pro@0.0.0 typecheck
> tsc --noEmit

(exit code 0)
$ npm run test

> sandcastle-pro@0.0.0 test
> vitest run


 RUN  v3.2.7 /private/var/folders/vc/q4cc4q0d7wlby9s98549rf400000gn/T/sandcastle-pro-worktree-uRXfE7/worktree

 ✓ test/issue-store.test.ts (38 tests) 4181ms
 ✓ test/init.test.ts (94 tests) 4791ms
 ✓ test/sandcastle-agent.test.ts (11 tests) 49ms
warning: You appear to have cloned an empty repository.
 ✓ test/named-issue.test.ts (24 tests) 5858ms
   ✓ A Run on one named Issue > builds the named Issue though a lower-numbered Issue of the Spec is ready  749ms
   ✓ A Run on one named Issue > takes 7 as the number of 07-beta-seven  451ms
   ✓ A Run on one named Issue > takes 07 as the number of 07-beta-seven  413ms
   ✓ A Run on one named Issue > takes 007 as the number of 07-beta-seven  393ms
   ✓ A Run on one named Issue > takes 12 as the number of 12-beta-twelve  390ms
   ✓ A Run on one named Issue > resumes a named Issue that is paused  371ms
   ✓ A Run on one named Issue > works on the named Issue though another is paused, and mentions the paused one  406ms
   ✓ A Run on one named Issue > refuses a named Issue when the Stack is ambiguous, naming the tops  570ms
   ✓ A Run on one named Issue > still stacks a named Issue on its awaiting-merge blocker  686ms
warning: You appear to have cloned an empty repository.
warning: You appear to have cloned an empty repository.
 ❯ test/gate-command.test.ts (5 tests | 1 failed) 1386ms
   ✓ sandcastle-pro gate > runs every command in order in the checkout's root, exits 0 and saves the log  385ms
   ✓ sandcastle-pro gate > stops at the first failure, exits 1 and names the failing command last  363ms
   × sandcastle-pro gate > with no config, gives a Run's message and exits with neither 0 nor 1 175ms
     → expected [ Array(1) ] to deeply equal [ Array(1) ]
   ✓ sandcastle-pro gate > with an invalid config, gives a Run's message and exits with neither 0 nor 1 219ms
   ✓ sandcastle-pro gate > with uncommitted changes, says so and runs the Gate on them 243ms
warning: You appear to have cloned an empty repository.
warning: You appear to have cloned an empty repository.
 ✓ test/coding-standards.test.ts (6 tests) 642ms
warning: You appear to have cloned an empty repository.
 ✓ test/spec-filter.test.ts (12 tests) 8519ms
   ✓ A Run limited to one Spec > picks the Spec's lowest-numbered ready Issue, though another Spec has a lower-numbered one  747ms
   ✓ A Run limited to one Spec > without --spec, still picks the lowest number across every Spec  449ms
   ✓ A Run limited to one Spec > catches up only the Spec's merged Issues, leaving another Spec's Issue files unchanged  440ms
   ✓ A Run limited to one Spec > never resumes another Spec's paused Issue, and resumes one of this Spec first  602ms
   ✓ A Run limited to one Spec > works through up to N of the Spec's Issues with --count N, and none of another Spec's  591ms
   ✓ A Run limited to one Spec > refuses a Spec with no directory before anything changes, listing the Specs that have Issues  327ms
   ✓ A Run limited to one Spec > refuses a Spec without Issues before anything changes, listing the Specs that have Issues  330ms
   ✓ A Run limited to one Spec, with stacking and Pull Requests > never stacks on another Spec's awaiting-merge Issues, even when they would make the Stack ambiguous  2555ms
   ✓ A Run limited to one Spec, with stacking and Pull Requests > without --spec, another Spec's two tops still stop the Run  636ms
   ✓ A Run limited to one Spec, with stacking and Pull Requests > uses the checked-out branch as the target branch: Issues start from it and their Pull Requests target it  1481ms
 ✓ test/auth.test.ts (5 tests) 9ms
 ✓ test/land-done.test.ts (6 tests) 3502ms
   ✓ land-done > commits and pushes only the done Issues when a non-done Issue sorts last  747ms
   ✓ land-done > uses the singular message for one done Issue  662ms
   ✓ land-done > exits 0 with a message when there are no done Issues  444ms
   ✓ land-done > exits 0 with a message when no Issue file changed  484ms
   ✓ land-done > refuses to run off the default branch  463ms
   ✓ land-done > keeps the commit and prints the recovery when the push is rejected  701ms
 ✓ test/config.test.ts (33 tests) 5158ms
   ✓ Project config > gives the Agent the default model, effort and iteration limits when the config only sets the Gate  418ms
   ✓ Project config > changes the default model, effort and iteration limits for both stages  495ms
 ✓ test/run-workflow.test.ts (72 tests) 23786ms
   ✓ Run Workflow > takes the lowest-numbered ready Issue to awaiting-merge on its own branch  799ms
   ✓ Run Workflow > sets the Issue to in-progress before the Implementer runs  426ms
   ✓ Run Workflow > gives an Issue's Model line to both of its stages, and only to that Issue  584ms
   ✓ Run Workflow > works without a GLOSSARY.md  372ms
   ✓ Run Workflow > tells both stages where scratch files go and to leave browser checks to the human under the native sandbox, and neither under Docker  746ms
   ✓ Run Workflow > moves an Issue that fails the Gate to ready-for-human with the output in its comments, keeping its branch  404ms
   ✓ Run Workflow > logs every Gate command with its exit code and output under .sandcastle/logs, and names the log in the Issue  413ms
   ✓ Run Workflow > runs the Gate without the node_modules/.bin dirs npx adds to PATH, so a tool only found there fails it  358ms
   ✓ Run Workflow > runs the Gate commands in order and stops at the first failure  506ms
   ✓ Run Workflow > processes exactly one Issue by default  405ms
   ✓ Run Workflow > processes up to N Issues one after another with count N  714ms
   ✓ Run Workflow > stops before the next Issue when the Gate fails, even with count N  458ms
   ✓ Run Workflow > stops early when fewer than N Issues are ready  481ms
   ✓ Next steps at the end of a Run > with stacking off, lists the Pull Requests in Issue order without the bottom-up wording, after the usage  1448ms
   ✓ Next steps at the end of a Run > names a stopped Issue with its status and what to do, and starts with land-done for an Issue the Run marked done  382ms
   ✓ Blocked Issues and merge detection > skips an Issue with an unfinished blocker and picks the next eligible one  398ms
   ✓ Blocked Issues and merge detection > picks an Issue unblocked by that merge in the same Run  343ms
   ✓ Review Session > runs exactly once, on the Issue's branch, after the Implementer and before the Gate  306ms
   ✓ Review Session > sends an Issue whose Review Session returns no Findings to ready-for-human and goes on to the next Issue  578ms
   ✓ Usage report > still prints the usage of finished Issues when a later Issue stops the Run with an error  329ms
   ✓ Usage report > prints usage for each Issue of a Run  381ms
   ✓ Finished work isn't re-implemented > still runs the Implementer when the branch ends in the work in progress of a failed Implementer  371ms
   ✓ Finished work isn't re-implemented > still runs the Implementer when a failed Implementer had committed all its work without printing the completion signal  525ms
   ✓ Finished work isn't re-implemented > skips the Implementer when a failed Implementer had printed the completion signal before failing  373ms
   ✓ The delete-head-branches warning > with stack true and the setting off, warns before any Issue is built, then carries on  482ms
   ✓ The delete-head-branches warning > with stack run and the setting off, warns before any Issue is built, then carries on  465ms
   ✓ The delete-head-branches warning > with stacking on and the setting on, says nothing about it  568ms
   ✓ The delete-head-branches warning > with stacking on and the setting unknown, logs that it couldn't check, then carries on  501ms
   ✓ The delete-head-branches warning > with stack false, never reads the setting  488ms
 ✓ test/pull-request.test.ts (35 tests) 26420ms
   ✓ Publishing a Pull Request > opens a Pull Request with the written body, followed by the host's Findings and usage sections, and records its URL  1202ms
   ✓ Publishing a Pull Request > runs the body writer once, after the Gate, with its own model and effort, defaulting to Sonnet at low effort  786ms
   ✓ Publishing a Pull Request > runs the body writer with the model and effort the config sets, whatever the Issue's Model line says  846ms
   ✓ Publishing a Pull Request > gives the body writer the Issue, Spec, Findings, Gate output, commits and diff  778ms
   ✓ Publishing a Pull Request > publishes the plain body with a note when the body writer returns no body  864ms
   ✓ Publishing a Pull Request > publishes the plain body when the body writer hits the usage limit, without pausing the Issue, and stops the Run  924ms
   ✓ Publishing a Pull Request > publishes the plain body when the body writer throws, without pausing the Issue, and carries on with the next Issue  1544ms
   ✓ Publishing a Pull Request > puts the branch back to the commit that passed the Gate when the body writer commits to it  1055ms
   ✓ Publishing a Pull Request > leaves empty sections out of the body  847ms
   ✓ Publishing a Pull Request > still moves the Issue to awaiting-merge when publishing fails, comments the error and carries on with the next Issue  823ms
   ✓ The Issue file on the Pull Request > commits the Issue file with its Run comments and Pull Request line onto the pushed branch  892ms
   ✓ The Issue file on the Pull Request > pulls the target branch and marks the Issue done after the Pull Request is merged, leaving other changes alone  1037ms
   ✓ The Issue file on the Pull Request > marks the Issue done after the merge when its local branch was deleted, as with Issue 04  1045ms
   ✓ The Issue file on the Pull Request > marks the Issue done after the merge when its Issue file differs from the branch's copy, as with Issue 08  1185ms
   ✓ The Issue file on the Pull Request > leaves the Issue file alone and warns when the target branch is not checked out  890ms
   ✓ The Issue file on the Pull Request > puts the Issue file back and warns when the pull fails  1022ms
   ✓ The Issue file on the Pull Request > when the Implementer ticks the Issue's boxes on its branch > merges the Run's header lines and comments into the branch's copy, keeping its ticked boxes  847ms
   ✓ The Issue file on the Pull Request > when the Implementer ticks the Issue's boxes on its branch > pulls the target branch and marks the Issue done after the merge, without an error from git  1109ms
   ✓ The Issue file on the Pull Request > when a retried Issue's file was committed on the target branch after its branch was cut > merges the target branch into the leftover branch, so the Pull Request merges without conflict  965ms
   ✓ The Issue file on the Pull Request > when a retried Issue's file was committed on the target branch after its branch was cut > resolves a conflict in the Issue file alone, keeping the branch's edits and the comments from both Runs  978ms
   ✓ The Issue file on the Pull Request > when a retried Issue's file was committed on the target branch after its branch was cut > does not resolve a conflict in the Issue file that would revert the human's edit to its text  1143ms
   ✓ The Issue file on the Pull Request > when a retried Issue's file was committed on the target branch after its branch was cut > does not merge the target branch when it conflicts in code, and sends the Issue to the human without a Pull Request  604ms
   ✓ The Issue file on the Pull Request > leaves no Issue-file commit on the branch when publishing fails  597ms
   ✓ The Issue file on the Pull Request > commits and pushes nothing for an Issue that fails the Gate  347ms
   ✓ The Issue file on the Pull Request > says the Pull Request was opened, with its URL, when the comment after opening it fails  508ms
   ✓ The Issue file on the Pull Request > says the Pull Request was opened when pushing the Issue file afterwards fails  606ms
   ✓ A reused branch behind its base > merges the base into the branch before the Review Session and the Gate when the merge is clean  875ms
   ✓ A reused branch behind its base > sends the Issue to ready-for-human, with no Review Session, Gate or Pull Request, when the merge conflicts  642ms
   ✓ A reused branch behind its base > merges nothing when the reused branch is already up to date with its base  542ms
fatal: path '01-first.txt' does not exist in 'issue/02-second'
fatal: path '02-second.txt' does not exist in 'issue/03-third'
 ✓ test/stacked-issues.test.ts (60 tests) 74318ms
   ✓ Stacked Issues > with stack on, builds a two-Issue chain in one Run, stacking the second on the first's branch  2367ms
   ✓ Stacked Issues > with stack off, stops after the first Issue and says the second is blocked by it  1126ms
   ✓ Stacked Issues > starts a Stacked Issue's plain body with the blocker line, and leaves a non-stacked body without it  2119ms
   ✓ Stacked Issues > names the blocker's branch, and no Pull Request, when the blocker has no Pull Request recorded  1467ms
   ✓ Stacked Issues > starts a Stacked Issue's written body with the blocker line, and leaves a non-stacked body as written  2042ms
   ✓ Picking rules for Stacked Issues at the runWorkflow seam > builds a three-Issue chain in one Run, each stacked on the one before  2001ms
   ✓ Resuming a paused Stacked Issue > resumes a Stacked Issue paused in the Review Session on its recorded base  1256ms
   ✓ Resuming a paused Stacked Issue > keeps the recorded base when the blocker was merged into the target branch while paused  1313ms
   ✓ Resuming a paused Stacked Issue > sends a Stacked Issue to ready-for-human when its Stacked on branch no longer exists locally  945ms
   ✓ Detecting merges of Stacked Issues > marks a Stacked Issue done when its Pull Request was merged into the target branch  1590ms
   ✓ Detecting merges of Stacked Issues > keeps a Stacked Issue awaiting-merge with a warning when its Pull Request was merged into its blocker's branch  1446ms
   ✓ Detecting merges of Stacked Issues > when its Pull Request was merged into its Base Issue's branch, and then the Base Issue into the target branch > marks it done, caught up, when its merge commit is in the target branch on origin  1798ms
   ✓ Detecting merges of Stacked Issues > when its Pull Request was merged into its Base Issue's branch, and then the Base Issue into the target branch > marks it done, caught up, when its head commit is in the target branch on origin  2080ms
   ✓ Detecting merges of Stacked Issues > when its Pull Request was merged into its Base Issue's branch, and then the Base Issue into the target branch > marks it done, caught up, when the Issue's local branch tip is in the target branch on origin  1930ms
   ✓ Detecting merges of Stacked Issues > keeps it awaiting-merge, and lists it to merge its Base Issue's branch rather than its own Pull Request, while that work is not in the target branch  1412ms
   ✓ Detecting merges of Stacked Issues > when catch-up's pull fails > starts the Next steps with why and how to fix it when local changes block the pull, and lists no merged Pull Request  1638ms
   ✓ Detecting merges of Stacked Issues > when catch-up's pull fails > says local commits block the fast-forward, and how to fix it  1468ms
   ✓ Detecting merges of Stacked Issues > stops before catch-up when the working copy has unmerged files, naming them and how to resolve them  1417ms
   ✓ Detecting merges of Stacked Issues > sends a Stacked Issue to ready-for-human when its blocker was closed and its own Pull Request's state can't be read  1322ms
   ✓ Detecting merges of Stacked Issues > names the blocker's file in the warning when discarding that file's local edit fails  1437ms
   ✓ Detecting merges of Stacked Issues > sends the Issues stacked on a closed Base Issue to ready-for-human with a comment naming it, once  1152ms
   ✓ Detecting merges of a Stacked Issue 'numbered above its blocker' > marks it done, caught up and without a Base Issue closed comment, when its Pull Request was merged into the target branch  1431ms
   ✓ Detecting merges of a Stacked Issue 'numbered above its blocker' > marks both done when the blocker and then the Stacked Issue were merged into the target branch  1621ms
   ✓ Detecting merges of a Stacked Issue 'numbered above its blocker' > sends it to ready-for-human with the Base Issue closed comment when its Pull Request is still open  1217ms
   ✓ Detecting merges of a Stacked Issue 'numbered below its blocker' > marks it done, caught up and without a Base Issue closed comment, when its Pull Request was merged into the target branch  1535ms
   ✓ Detecting merges of a Stacked Issue 'numbered below its blocker' > marks both done when the blocker and then the Stacked Issue were merged into the target branch  1689ms
   ✓ Detecting merges of a Stacked Issue 'numbered below its blocker' > sends it to ready-for-human with the Base Issue closed comment when its Pull Request is still open  1167ms
   ✓ A closed Pull Request in a three-Issue Stack > makes the bottom Issue wontfix and sends both Issues above it to ready-for-human, naming it, once  1599ms
   ✓ A closed Pull Request in a three-Issue Stack > marks an Issue above the closed one done when its Pull Request was merged into the target branch  1922ms
   ✓ A closed Pull Request in a three-Issue Stack > leaves the Issue below a closed one in the middle of the Stack awaiting-merge  1616ms
   ✓ A closed Pull Request in a three-Issue Stack > names the lowest closed Issue when two in one Stack were closed  1583ms
   ✓ Run stacking with "stack": "run" > stacks three Issues that don't block each other into one Stack in a --count 3 Run  1733ms
   ✓ Run stacking with "stack": "run" > ends with Next steps listing the Pull Requests from the bottom of the Stack, merged with merge commits  1661ms
   ✓ Run stacking with "stack": "run" > starts Next steps with land-done when the Run marked a merged Issue done, but not for a Pull Request alone  1400ms
   ✓ Run stacking with "stack": "run" > starts a new Run on the unmerged Issue an earlier Run left, across features  1151ms
   ✓ Run stacking with "stack": "run" > starts the next Issue from the target branch once everything is merged  1364ms
   ✓ Run stacking with "stack": "run" > after the Issue at the top of the Stack is merged > marks it done and starts the next Issue from the target branch when its local branch was deleted, as with Issue 04  1413ms
   ✓ Run stacking with "stack": "run" > after the Issue at the top of the Stack is merged > marks it done and starts the next Issue from the target branch when its Issue file differs from the branch's copy, as with Issue 08  1540ms
   ✓ Run stacking with "stack": "run" > after the Issue at the top of the Stack is merged > never stacks on it when the Run can't catch up, and warns naming it and why  940ms
   ✓ Run stacking with "stack": "run" > after the Issue at the top of the Stack is merged > never stacks on it when its Pull Request's state can't be read, and warns naming it and the reason  866ms
   ✓ Run stacking with "stack": "run" > after the Issue at the top of the Stack is merged > never stacks on it when its Pull Request was closed, and starts the next Issue from the target branch  1129ms
   ✓ Run stacking with "stack": "run" > keeps a Base Issue marked done but not yet Landed, and doesn't stack on it, when the Issue stacked on it is merged in a later Run  2129ms
   ✓ Run stacking with "stack": "run" > never stacks on a top whose Pull Request was merged into its own Base Issue's branch  310ms
   ✓ Run stacking with "stack": "run" > starts an Issue whose two awaiting-merge blockers are both in the Stack, on the top  721ms
   ✓ Run stacking with "stack": "run" > stacks the next Run on the Issue below one that failed the Gate  1259ms
   ✓ Run stacking with "stack": "run" > sends an Issue set back to ready-for-agent to ready-for-human when its Base Issue is no longer the top, and carries on  1923ms
   ✓ Run stacking with "stack": "run" > starts an Issue set back to ready-for-agent from the target branch once its Base Issue's Pull Request is merged  1857ms
   ✓ Run stacking with "stack": "run" > names the way out in the Next steps, and prints no usage, for an Issue whose unmerged Base Issue is no longer the top  1329ms
   ✓ Run stacking with "stack": "run" > starts an Issue set back to ready-for-agent on its recorded Base Issue when that is still the top  1217ms

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  test/gate-command.test.ts > sandcastle-pro gate > with no config, gives a Run's message and exits with neither 0 nor 1
AssertionError: expected [ Array(1) ] to deeply equal [ Array(1) ]

[32m- Expected[39m
[31m+ Received[39m

[2m  [[22m
[32m-   "No sandcastle-pro.config.json in /var/folders/vc/q4cc4q0d7wlby9s98549rf400000gn/T/sandcastle-pro-test-eYW1SE. Run `npx sandcastle-pro init` to create one.",[39m
[31m+   "No sandcastle-pro.config.json in /private/var/folders/vc/q4cc4q0d7wlby9s98549rf400000gn/T/sandcastle-pro-test-eYW1SE. Run `npx sandcastle-pro init` to create one.",[39m
[2m  ][22m

 ❯ test/gate-command.test.ts:95:20
     93|     expect([0, 1]).not.toContain(code);
     94|     expect(runError).toMatch(/No sandcastle-pro\.config\.json/);
     95|     expect(errors).toEqual([runError]);
       |                    ^
     96|     expect(output).toEqual([]);
     97|   });

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯


 Test Files  1 failed | 12 passed (13)
      Tests  1 failed | 400 passed (401)
   Start at  13:50:37
   Duration  74.90s (transform 635ms, setup 0ms, collect 2.51s, tests 158.62s, environment 2ms, prepare 1.01s)

(exit code 1)
```

**Gate failure fixed by hand**: the failing test compared `/var/...` with `/private/var/...`, the same macOS temp directory spelled two ways. `createTempRepo` in `test/helpers.ts` now returns the resolved path (commit b71f1ba on `issue/03-run-only-the-gate`).

**Base Issue merged**: this Issue was stacked on Issue 02's branch `issue/02-run-one-named-issue`, whose work is now on the target branch `main`, and nothing is awaiting merge. The Run removed the `Stacked on:` line and started it from `main`.

**Implementer skipped**: issue/03-run-only-the-gate already has 4 commits ahead of main, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

**Merged main into issue/03-run-only-the-gate**: main has 3 commits that issue/03-run-only-the-gate doesn't, so the Run merged main into issue/03-run-only-the-gate before the Review Session and the Gate.

Usage: Review Session 4 input, 1,575 output, 32,504 cache creation, 55,870 cache read.

**Review Session: Non-critical Findings**

- `gate` prints the commands' output only after the whole Gate finishes, not as each command runs, so a long `npm ci` shows nothing for a while.
- Run from a linked worktree, `gate` writes its log under that worktree's `.sandcastle/logs/`, while a Run writes its Gate logs under the main checkout's; arguably not 'with the other Gate logs' in that case.
- When `.sandcastle/logs/` is not git-ignored (a project that didn't run `init`), logs from earlier `gate` runs make the next one report uncommitted changes.
- The usage text in src/cli.ts says `gate` exits 2 only when the config is missing or invalid, while the README also lists not being in a git checkout, being given arguments and unexpected errors; the usage text could list them too.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-03-2026-12-29T06-29-55-484Z.log`).

Usage: Body writer 2 input, 1,396 output, 38,219 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/61
