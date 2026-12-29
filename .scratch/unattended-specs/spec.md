# Spec: What the Loop Driver needs to build one Spec unattended

Status: ready-for-agent

## Problem Statement

The Software Factory's Loop Driver, in the `software-factory` repo, will build one whole Spec at a time on a branch of its own while I'm away. It wraps this Preset and never forks it, so what it's missing has to be added here:

- A Run picks from the Issues of every Spec together, sorted by number. The Loop Driver can't keep it to one Spec.
- A Run always picks the lowest number. An Issue the Loop Driver writes to repair something gets the highest number, so it would be built last instead of next.
- A Run skips the Implementer when an Issue's branch already has commits. An Issue that failed and that I then corrected is only reviewed and checked again, never rebuilt.
- The Gate only runs as part of an Issue. The Loop Driver must also run it after merging the target branch in.
- `land-done` refuses every branch but the default one.

## Solution

- `sandcastle-pro run --spec <feature>` works on that Spec's Issues only.
- `sandcastle-pro run --spec <feature> --issue <NN>` works on that one Issue.
- `sandcastle-pro run --spec <feature> --issue <NN> --reimplement` runs the Implementer on that Issue even when its branch already has commits.
- `sandcastle-pro gate` runs the configured Gate on what is checked out.
- `land-done --branch <name>` Lands on the named branch.

Without these options and this command, everything works as it does today.

## User Stories

1. As the human, I want to limit a Run to one Spec, so that work from different Specs never mixes.
2. As the human, I want catch-up limited to that Spec too, so that a Run never touches another Spec's Issue files.
3. As the human, I want another Spec's paused or unmerged Issues left out of the choice, so that they don't hold this Spec up.
4. As the human, I want an unknown Spec refused with a list of the Specs there are, so that a typo is caught at once.
5. As the human, I want to name the one Issue to work on, so that an urgent fix can go before lower numbers.
6. As the human, I want a named Issue that can't start refused with the reason, so that another one is never built instead.
7. As the human, I want to run the Gate by itself, so that I can check a branch no Issue belongs to.
8. As the human, I want the Gate's exit code to say whether it passed, so that a script can act on it.
9. As the human, I want `land-done` to accept another branch only when I name it, so that I never Land in the wrong place by accident.
10. As the human, I want to have the Implementer run again on an Issue I corrected after it failed, so that my correction is built and not only the old code checked again.

## Implementation Decisions

- `<feature>` is the name of the Spec's directory under `.scratch/`.
- `--spec` limits everything a Run decides from Issue files: catch-up, resuming a `paused` Issue, picking, blocked Issues, and what counts as the Stack. The filter belongs in the Issue Store, so that no caller has to repeat it.
- The target branch stays the branch that is checked out. The Loop Driver checks out its own branch before a Run.
- `--issue` needs `--spec`, because numbers repeat between Specs. It can't be combined with `--count`.
- `--reimplement` needs `--issue`, so that it never applies to an Issue nobody named. It keeps the branch and its commits; it doesn't start over. Skipping the Implementer stays the default, because it saves usage when only the review or the Gate has to be repeated.
- The gate command uses the same code as the Gate in a Run. It runs in the current checkout, not a new worktree, so the dependencies it installs stay there for whoever starts the app next.
- `land-done` stays a script in the README, tested from there.

## Testing Decisions

- Test what is visible from outside: Issue files, branches, output and exit codes, through the existing seams (the Issue Store, the Run with a fake agent, and the script taken from the README).
- Existing tests pass unchanged, which shows that nothing changes without the new options.

## Out of Scope

- Building several Issues at the same time.
- Anything about judging, merging or handing back. That belongs to the Loop Driver.

## Further Notes

The full plan is the Spec "Build whole Specs unattended and hand them back" in the `software-factory` repo.
