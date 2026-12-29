# sandcastle-pro

A preset for [Sandcastle](https://www.npmjs.com/package/@ai-hero/sandcastle) that fits autonomous coding Runs into a Claude Pro usage window. You plan a feature as a Spec and a set of Issues in markdown. A Run then works through the Issues one at a time, each on its own branch: an Implementer agent builds it, a Review Session fixes Critical Findings, and your Gate commands (tests, typecheck, lint) must pass. Each finished Issue waits for you as a branch or a Pull Request. You review and merge. Agents never merge, and when the usage limit hits, the Issue is paused and resumed on the next Run.

## Requirements

- Node.js 20 or later, and git.
- A Claude Pro or Max subscription (or an Anthropic API key).
- On macOS, a git that isn't Apple's `/usr/bin/git`, because the Seatbelt sandbox blocks it: `brew install git`, then check with `which git`.
- For Pull Requests: the repo's `origin` on GitHub, and the [GitHub CLI](https://cli.github.com/) logged in (`gh auth login`).
- Optional: Docker, if you want `--sandbox docker`.

`init` checks these for you and names the fix for anything missing.

## Quick start

> Not published to npm yet. Until then, install from source (see [Contributing](#contributing)) and run `sandcastle-pro ...` instead of `npx sandcastle-pro ...`.

```sh
cd your-project
npm install -D sandcastle-pro
npx sandcastle-pro init
```

`init` checks your machine, asks a few questions (say yes to Pull Requests and to stacking), and writes its files. Then follow the numbered "Next steps" it prints. They are one-time setup steps, listing only what is still left, for example:

- Run `claude setup-token`, and put the token in `.sandcastle/.env` as `CLAUDE_CODE_OAUTH_TOKEN=...`.
- Add rules for your codebase to `.sandcastle/CODING_STANDARDS.md`.
- Install [`land-done`](#optional-helper-land-done) on your `PATH`.

Then write your first Issues and start [the AFK loop](#the-afk-loop).

## The AFK loop

**Before the loop: write Issues.** Plan a feature in a normal Claude Code session as a Spec and a set of Issues (see [Issues](#issues)). Set the ones a Run may pick to `ready-for-agent`, then commit and push them.

Then loop:

```
 ┌─▶ 1. Run     sandcastle-pro run --count 3
 │   2. Land    land-done
 │   3. Merge   review the new Pull Requests, merge them bottom-up, with merge commits
 └── back to 1
```

1. **Run** `sandcastle-pro run --count 3`. It first catches up: it marks the Issues you merged since the last Run `done`. Then it builds up to three Issues, each stacked on the one before it, and opens a Pull Request for each.
2. **Land:** `land-done` commits and pushes those `done` Issue files. Land comes right after a Run, because a Run's catch-up step is what marks merged Issues `done`. Running `land-done` straight after merging finds nothing: nothing is `done` until the next Run.
   - **Don't commit `awaiting-merge` files after you merge.** The merged branch already brings that change to the target branch. Committing it again makes your local branch diverge from GitHub's, and the next Run's `git pull --ff-only` fails. Leave them alone, and the next Run catches them up.
   - **To Land the last batch**, after merging it, run `sandcastle-pro run` once more. With no ready Issues left, it catches up and prints "Nothing for a Run to do." followed by the `land-done` reminder. Then run `land-done`.
3. **Merge:** review the new Pull Requests and merge them **bottom-up**, starting with the one that targets the target branch, so GitHub retargets each next Pull Request to the target branch. Use **merge commits**, because a squash merge rewrites the commits the next Pull Request in the Stack is built on, so it shows them again and conflicts. See [Stacking](#stacking).

Then back to 1, or to writing Issues when you're out of them.

### Before you leave

- [ ] You're on the target branch (usually `main`).
- [ ] The working tree is clean.
- [ ] Your Issues are committed and pushed.
- [ ] The token is in `.sandcastle/.env`.
- [ ] "Automatically delete head branches" is on (Settings → General → Pull Requests). A Run with stacking warns when it is off.

### When you're back

- [ ] Read the "Next steps" block the Run printed at the end: the Pull Requests to merge, in order, and any Issue that stopped.
- [ ] `ready-for-human`: fix it by hand, or edit the Issue and set `ready-for-agent`. Its branch keeps its commits, so the next Run skips the Implementer; to have your correction built, run it with `--spec <feature> --issue <NN> --reimplement`.
- [ ] `paused`: run again after the usage window resets. The next Run resumes it first.
- [ ] `needs-info`: fix the Spec or the Issue, then set `ready-for-agent`.

## Commands

| Command | What it does |
|---|---|
| `sandcastle-pro init` | Set up the current project (see below). |
| `sandcastle-pro run` | Catch up on merged Pull Requests, then work on the next ready Issue. |
| `sandcastle-pro run --count N` | Same, but work through up to N Issues one after another. |
| `sandcastle-pro run --spec <feature>` | Same, but only for the Issues of the Spec in `.scratch/<feature>/`. Combines with `--count N`. |
| `sandcastle-pro run --spec <feature> --issue <NN>` | Same, but work on Issue NN of that Spec alone, whatever other Issues are ready. |
| `sandcastle-pro run --spec <feature> --issue <NN> --reimplement` | Same, but run the Implementer on Issue NN even when its branch already has commits. |
| `sandcastle-pro gate` | Run the configured Gate on what is checked out, without an Issue, an agent or a token. |

With a linked install, run `sandcastle-pro ...` directly. With an npm install, use `npx sandcastle-pro ...`.

### `init`

`sandcastle-pro init` makes a project ready for Runs. It never overwrites a file, and may append to one with your OK. It:

- checks that Node is 20 or later, that `git` on macOS isn't Apple's `/usr/bin/git`, and, when `origin` is on GitHub, that `gh` is installed and logged in; a failed check names its fix and never stops `init`;
- detects Gate commands from package scripts, Python project config and Makefile targets, and asks you to keep, drop or add commands;
- puts an install command first when it detects package scripts, such as `npm ci --no-audit --no-fund` (exact, from the lockfile) or `pnpm install --frozen-lockfile`, because the Gate runs in a fresh worktree with no `node_modules`;
- offers to turn on Pull Requests, when `origin` is on GitHub and `gh` is logged in;
- once Pull Requests are on, offers to turn on stacking (`"stack": "run"`); with stacking on, reads the repo's "Automatically delete head branches" setting through `gh` and, when it is off, asks before turning it on (if that fails, or you say no, it goes into "Next steps");
- writes `sandcastle-pro.config.json`, `.sandcastle/CODING_STANDARDS.md`, `.sandcastle/.env.example` and `docs/agents/sandcastle-pro-issues.md`;
- adds `.sandcastle/.env`, `.sandcastle/logs/` and `.sandcastle/worktrees/` to `.gitignore`;
- offers to run `claude setup-token` and write the token to `.sandcastle/.env` (readable only by you), when that file doesn't exist yet (the default is no); the token is never printed;
- offers to append one line to `CLAUDE.md` that points to `docs/agents/sandcastle-pro-issues.md`, when `CLAUDE.md` exists and doesn't mention it yet (the default is no).

| Option | What it does |
|---|---|
| `--gate CMD` | Use this Gate command instead of the detected ones. Repeat it for each command, in the order they run. |
| `--sandbox native` | Seatbelt on macOS, bubblewrap on Linux. The default on those systems. |
| `--sandbox docker` | Docker, for stronger isolation. The default on other systems. |
| `--non-interactive` | Never ask questions or change anything on GitHub: use the detected Gate commands. This is also the default without a terminal. |

It ends with a numbered "Next steps" list of only what is still left, which can include:

1. Run `claude setup-token`, and put the token in `.sandcastle/.env` as `CLAUDE_CODE_OAUTH_TOKEN=...` (copy it from `.sandcastle/.env.example`). To bill the API instead, set `ANTHROPIC_API_KEY` there.
2. Add rules for your codebase to `.sandcastle/CODING_STANDARDS.md`. The agents follow them, and the Review Session checks against them.
3. Point `CLAUDE.md` (or your agents' instructions) at `docs/agents/sandcastle-pro-issues.md`, if it doesn't yet.
4. Write your first Issues (see [Issues](#issues)).
5. Install [`land-done`](#optional-helper-land-done), if it isn't on your `PATH` yet.

Any failed check comes first in the list, with its fix.

### `run`

A Run:

1. **Catches up.** If any Pull Requests were merged into the target branch, it pulls the target branch and marks their Issues `done`. GitHub's merged state decides this, even when the Issue's branch was deleted or its Issue file was edited. The merged Issue file replaces local edits to it, and no other file is touched. A Pull Request merged into another branch, such as its Base Issue's branch, counts once its merge commit or head commit is in the target branch on `origin`. A Run never stacks a new Issue on an Issue whose Pull Request is merged, or whose state it can't read. It warns instead. If the pull fails, the Next steps start with why and the command that fixes it. A Run that finds unmerged (conflicted) files in the working copy stops before catching up, and names them.
2. **Picks Issues.** It resumes a `paused` Issue first, then picks the lowest-numbered `ready-for-agent` Issue whose blockers are done.
3. **Builds each Issue** on branch `issue/NN-slug`: Implementer, Review Session, then the Gate. The Implementer stops as soon as it prints the completion signal. If a newly started Issue's branch already has commits, for example because the Issue was set back to `ready-for-agent`, the Run skips the Implementer and goes straight to the Review Session and the Gate, unless you name the Issue with `--reimplement` (see below). If the branch is behind its base, the Run first merges the base into it with a merge commit, so the Review Session and the Gate check what the Pull Request will merge. If that merge conflicts outside the Issue file, the Issue goes to `ready-for-human` instead, with the branch left as it was.
4. **Finishes each Issue.** If the Gate passes, the Issue becomes `awaiting-merge`, and with `pullRequest` on, the branch is pushed and a Pull Request opened. If the Gate fails or a Critical Finding stays unfixed, the Issue becomes `ready-for-human` and the Run stops. If the Review Session ends without a valid block of Findings, the Gate doesn't run: the Issue becomes `ready-for-human` and the Run goes on to the next Issue. At the usage limit, the Issue becomes `paused` and the Run stops.

With `--spec <feature>`, where `<feature>` is the name of the Spec's directory under `.scratch/`, the Run sees only that Spec's Issues. Catch-up marks only its merged Issues `done` and leaves every other Spec's Issue files as they are. It resumes only its `paused` Issues and picks its lowest-numbered ready Issue, even when another Spec has a lower-numbered one. Another Spec's `awaiting-merge` Issues are not part of the Stack, so nothing is stacked on them. The messages about blocked Issues and the Next steps cover only that Spec. A Spec with no directory, or no Issues, is refused before anything changes, with a list of the Specs that have Issues, and the Run exits with code 1. Without `--spec`, a Run sees the Issues of every Spec.

With `--spec <feature> --issue <NN>`, the Run catches up as usual, then works on Issue NN of that Spec alone, even when lower-numbered Issues are ready, so an urgent fix can go first. `7` and `07` name the same Issue. A named Issue that is `paused` is resumed. When another Issue is `paused`, the named one is still the one worked on, the Run says which Issue is paused, and a later Run resumes it. Blockers and stacking work as they always do, and a named Issue that can't start is refused with the reason: its status (only `ready-for-agent` and `paused` Issues can be worked on), its unfinished blockers, or a Stack with two or more tops. The Run then builds no other Issue instead, and exits with code 1. A number the Spec has no Issue file for is refused before anything changes, with a message naming the Spec. `--issue` needs `--spec`, because Issue numbers repeat between Specs, and can't be combined with `--count`; either mistake is a usage error (exit code 2).

With `--spec <feature> --issue <NN> --reimplement`, the Implementer runs on Issue NN even when its branch already has commits, for an Issue that failed and that you corrected before setting it back to `ready-for-agent`. The branch keeps its commits, and the Implementer adds to them: it gets the Issue as it is now, with your changes and the comments of earlier Runs, and is told that the branch has commits from an earlier attempt, to change where the Issue or those comments ask for it. A branch behind its base is first caught up with it, as when the Implementer is skipped, and a conflict sends the Issue to `ready-for-human` the same way. Then the Review Session and the Gate run, even if the Implementer added no commits. A comment on the Issue says that the Implementer ran again. On a branch without commits yet, the option changes nothing, and a `paused` Issue is resumed in the stage it stopped in. `--reimplement` without `--issue` is a usage error (exit code 2). Skipping the Implementer stays the default, because it saves usage when only the Review Session or the Gate has to be repeated.

Run it from the target branch (usually `main`), with a clean working tree. The target branch is whichever branch is checked out: Issues start from it, and their Pull Requests target it. A Run never commits to the target branch: it marks merged Issues `done` in your working copy only, for you to [Land](#landing). It exits with code 1 when an Issue failed the Gate, kept an unfixed Critical Finding, got no valid Findings from its Review Session, is stacked on a branch that no longer exists locally, or has a reused branch that conflicts with its base. An Issue sent back because its Base Issue is no longer the top of the Stack does not make it exit 1. It prints the token usage per Issue at the end, then a "Next steps" block: the Pull Requests to merge, in order, any Issue that stopped and what to do about it, and, when the Run marked Issues `done` or opened Pull Requests, a reminder to run `land-done`.

### `gate`

`sandcastle-pro gate` runs the `gate` commands from `sandcastle-pro.config.json` on whatever is checked out, for example a branch no Issue belongs to, or the target branch after merging another branch in. It uses the same code as the Gate in a Run: the commands run in order, in the root of the current checkout (from any directory inside it), and it stops at the first command that fails. Unlike a Run, it doesn't use a new worktree, so what the commands install, such as `node_modules`, stays in the checkout. It needs no Issue, agent or token, changes no Issue file, commits nothing and pushes nothing. When the checkout has uncommitted changes, it says so and runs the Gate on them anyway.

It prints each command's output, then the path of the full log, saved under `.sandcastle/logs/` with the other Gate logs. Its exit code says how the Gate went, so a script can act on it:

| Exit code | Meaning |
|---|---|
| `0` | Every command passed. |
| `1` | A command failed. The last line printed names it and its exit code. |
| `2` | The Gate didn't run: `sandcastle-pro.config.json` is missing or invalid (with the same message as a Run), the directory is not in a git checkout, `gate` was given arguments, or another error stopped it, such as a log that could not be written. |

## Config

`sandcastle-pro.config.json` at the repo root. Only `gate` is required.

| Key | Default | What it does |
|---|---|---|
| `gate` | (required) | Gate commands, run in order on the Issue's branch. All must pass. |
| `model` | `claude-opus-5-5` | Model for the Implementer and Review Session. An Issue's `Model:` line overrides it. |
| `effort` | `medium` | Reasoning effort. |
| `maxIterations.implementer` | `3` | Most iterations the Implementer gets per Issue. A new iteration starts only when the last one ended without printing the completion signal. |
| `maxIterations.reviewSession` | `1` | Most iterations the Review Session gets per Issue. |
| `sandbox` | `native` | `native` or `docker`. |
| `pullRequest` | `false` | Push each Issue that passes the Gate, and open a Pull Request for it. Turn it on. |
| `bodyWriter.model` | `claude-sonnet-5-5` | Model that writes Pull Request bodies. |
| `bodyWriter.effort` | `low` | Its reasoning effort. |
| `stack` | `false` | Set it to `"run"`: every Issue is built on top of the unmerged work before it (see [Stacking](#stacking)). Needs `pullRequest`. |

The recommended setup, and the one [the AFK loop](#the-afk-loop) assumes, is `"pullRequest": true` with `"stack": "run"`.

### Screenshots and visual checks

Browsers can't launch in the native sandbox on macOS: Sandcastle's Seatbelt profile allows only a fixed list of Mach-port lookups, and Chromium, Firefox and WebKit all need more. The Implementer and Review Session are told this, so they leave screenshots and visual checks to you and say so in their comments.

The Gate runs on the host, not in the sandbox (see [ADR 0002](docs/adr/0002-sandbox-implements-and-reviews-only.md)), so browsers work there. To get screenshots automatically, add a screenshot command to your `gate`, for example a Playwright script that saves images and fails on a broken page. Or put the visual checks in their own `ready-for-human` Issue.

## Issues

Issues are markdown files in your repo. Plan them in a normal Claude Code session, and let a Run implement them.

```
.scratch/<feature>/spec.md               the Spec
.scratch/<feature>/issues/01-first.md    one Issue per file, numbered from 01
```

An Issue starts with a few header lines, followed by what to build and a checklist:

```md
# 01: Add the login form

Status: ready-for-agent
Blocked by: None

**What to build:** ...

- [ ] The form posts to /login.
- [ ] A wrong password shows an error.
```

| Status | Set by | Meaning |
|---|---|---|
| `needs-triage` | you | Not evaluated yet. |
| `ready-for-agent` | you | Fully specified. A Run may pick it. |
| `ready-for-human` | you or a Run | Needs a person. A Run sets it when the Gate fails, a Critical Finding stays unfixed or the Review Session returns no Findings. |
| `wontfix` | you | Won't be done. |
| `in-progress` | Run | A Run is working on it. |
| `paused` | Run | Hit the usage limit. The next Run resumes it first. |
| `needs-info` | Run | The Review Session thinks the Spec is wrong. Fix it, then set `ready-for-agent`. |
| `awaiting-merge` | Run | Passed the Gate. Review and merge it. |
| `done` | Run | Merged into the target branch. The next Run's startup detects this. |

The full format, including `Spec:`, `Model:` and the lines a Run adds, is in [docs/agents/sandcastle-pro-issues.md](docs/agents/sandcastle-pro-issues.md).

## Stacking

A Stacked Issue is an Issue started on the branch of another Issue that is not merged yet: its Base Issue. Its branch is cut from the tip of the Base Issue's branch, its Review Session sees only its own work, the Gate runs on all the unmerged work below it at once, and its Pull Request targets the Base Issue's branch. The Issues awaiting merge, each started on the one before it, form the Stack.

Use `"stack": "run"` in `sandcastle-pro.config.json`. Every Issue becomes a Stacked Issue on the top of the Stack: the newest `awaiting-merge` Issue that nothing is stacked on yet. The Base Issue is usually not one of the Issue's blockers. When nothing is `awaiting-merge`, the Issue starts from the target branch. So with `--count 3`, the second Issue is stacked on the first and the third on the second, and the next Run carries on from the top of whatever you haven't merged. Issues that edit the same files never conflict with each other, and a break between them fails the Gate in the sandbox instead of after you merge. An Issue whose blockers are `awaiting-merge` starts only when they are in the Stack below the top. If the Run finds two or more tops, it starts nothing and names them; merge or close Pull Requests until one Stack remains. When you set an Issue back to `ready-for-agent` and its Base Issue is no longer the top, it goes to `ready-for-human` and the Next steps say how to rebase or restart it; but when that Base Issue has since been merged and nothing is awaiting merge, the Run removes the `Stacked on:` line, says so on the Issue, and starts it from the target branch.

The Pull Request body of a Stacked Issue starts with a line naming its Base Issue and that Issue's Pull Request, and the "Pull Request opened" comment on the Issue names it too.

Set up the repository before turning it on (`init` offers the first and last of these):

- **It requires `pullRequest`.** `"stack": "run"` with `"pullRequest": false` is a config error.
- **Merge with merge commits, not squash merges.** A squash merge rewrites the Base Issue's commits, so the next Pull Request in the Stack would show them again and conflict.
- **Turn on "Automatically delete head branches"** (Settings → General → Pull Requests). When the Base Issue's branch is deleted on merge, GitHub retargets the next Pull Request to the target branch. An Issue is `done` only once its Pull Request is merged into the target branch. A Run with stacking on warns at start when this setting is off.

Then, when you merge:

- **Merge the Stack from the bottom up**, starting with the Pull Request that targets the target branch. GitHub then retargets each next Pull Request to the target branch without a conflict. A Stacked Issue merged into its Base Issue's branch instead stays `awaiting-merge`, and the Run warns about it, until that branch is merged into the target branch too.
- **Change only the top Pull Request.** Pushing to a Pull Request lower in the Stack leaves the Issues above it built on the old version, which brings back the conflicts stacking prevents. To fix a lower one, merge it as it is and put the fix in a follow-up Issue, which the next Run stacks on the top.
- **Closing a Pull Request without merging** makes its Issue `wontfix` and sends every Issue above it in the Stack to `ready-for-human`.

The Run never rebases a Stacked Issue or merges its Base Issue into it. If a Base Issue changes after an Issue was stacked on it, bringing the Stacked Issue up to date is up to you.

Other values of `stack`, if you don't want the Stack:

- **`true`.** Only an Issue whose one unmerged blocker is `awaiting-merge` becomes a Stacked Issue, on that blocker's branch. Issues that don't block each other each start from the target branch, so their Pull Requests can conflict once you merge the first one. An Issue with two or more unmerged blockers waits. It also requires `pullRequest`.
- **`false`** (the default). No stacking: every Issue starts from the target branch, and only `done` blockers count.

## Landing

To Land is to commit and push the Issue files a Run marked `done`, on the target branch, after their Pull Requests are merged. A Run never commits to the target branch, so this is up to you. Commit only the `done` files: never the `awaiting-merge` ones, which the merged branches already bring (see step 2 of [the AFK loop](#the-afk-loop)).

### Optional helper: `land-done`

Landing as one command. Install it once: save this as an executable script on your `PATH`, for example `~/.local/bin/land-done`, and make it executable with `chmod +x`. It must run on the default branch, unless you name another one with `--branch <name>`: `land-done --branch spec/v1` Lands on `spec/v1`, which must be the branch checked out, and pushes it to `spec/v1` on `origin`, also when the branch has no upstream set. It commits and pushes only the changed Issue files whose status is `done`, and leaves everything else uncommitted. If `git push` is rejected because the remote moved on, for example because you merged Pull Requests after the Run, it keeps the commit and tells you to run `git pull --rebase --autostash`, then `git push`. `--autostash` is needed because the Issue files the Run left uncommitted would otherwise block the rebase. It never pulls or rebases on its own.

```sh
#!/bin/sh
set -e
usage() { echo "usage: land-done [--branch <name>]" >&2; exit 2; }
target=
while [ $# -gt 0 ]; do
  case "$1" in
    --branch)
      case "${2-}" in ''|-*) usage ;; esac
      target=$2
      shift 2 ;;
    *) usage ;;
  esac
done
cd "$(git rev-parse --show-toplevel)"
branch=$(git symbolic-ref --short HEAD)
if [ -z "$target" ]; then
  target=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')
  target=${target:-main}
  named=
else
  named=yes
fi
[ "$branch" = "$target" ] || { echo "land-done: on '$branch', not '$target'." >&2; exit 1; }

files=$(git diff --name-only -- .scratch | grep '\.md$' \
  | while read -r f; do
      if grep -qE '^\**Status\**:\**[[:space:]]*done\b' "$f"; then echo "$f"; fi
    done)
[ -n "$files" ] || { echo "land-done: no done Issues to commit."; exit 0; }

numbers=$(echo "$files" | sed -E 's|.*/([0-9]+)-[^/]*$|\1|' | paste -sd ',' - | sed 's/,/, /g')
case "$numbers" in
  *,*) message="Mark Issues $numbers as done" ;;
  *) message="Mark Issue $numbers as done" ;;
esac
echo "$files" | while read -r f; do git add -- "$f"; done
git commit -q -m "$message"
echo "land-done: committed \"$message\"."
push() { if [ -n "$named" ]; then git push -q origin "$target"; else git push -q; fi; }
if ! push; then
  echo "land-done: the commit was made, but git push failed." >&2
  echo "land-done: if the remote moved on, run 'git pull --rebase --autostash', then 'git push'." >&2
  exit 1
fi
echo "land-done: pushed to '$target'."
```

In Claude Code, run it with `! land-done`. `--branch` came after the first version of this script: if you installed it before, replace your installed copy with the script above by hand to get it.

## Contributing

### Install from source

```sh
git clone https://github.com/layugjohann/sandcastle-pro.git
cd sandcastle-pro
npm install
npm run build
npm link          # puts `sandcastle-pro` on your PATH
```

Then, in each project where you want to use it:

```sh
cd your-project
sandcastle-pro init
```

### Update

- **From source:** run `git pull && npm install && npm run build` in the sandcastle-pro clone. Every linked project picks up the new build right away, because `dist` isn't committed and the link points at your clone.
- **From npm:** `npm install -D sandcastle-pro@latest`.

You don't need to run `init` again after an update. Read the changes for any new config keys you might want to turn on.

### Uninstall

- **From source:** `npm unlink -g sandcastle-pro`.
- **From npm:** `npm uninstall sandcastle-pro`.
