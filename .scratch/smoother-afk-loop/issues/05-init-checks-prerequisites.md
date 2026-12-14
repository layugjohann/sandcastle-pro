# 05: `init` checks prerequisites and ends with "Next steps"

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/42
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 3–7, 17, 18)

**What to build:** Today a new user has to read the README's Requirements list and find missing prerequisites partway through: Apple's `/usr/bin/git` is blocked by Seatbelt, and `gh` may not be logged in. Make `init` check the machine itself, and end with a numbered list of exactly what's left to do.

First, a prefactor: replace `initProject`'s `ghAuthenticated` dependency with one injected host dependency. It covers everything `init` asks of the machine: the Node version, the path of `git` on `PATH`, and whether `gh` is logged in. Later Issues extend it with GitHub's delete-head-branches setting (07) and `claude setup-token` (10). Production uses real commands, and tests pass a fake.

- [x] `initProject` takes a single host dependency in place of `ghAuthenticated`, and the existing `init` tests use a fake host.
- [x] `init` reports a Node version below 20, with the fix.
- [x] On macOS, `init` reports when `git` on `PATH` is `/usr/bin/git`, with the fix: `brew install git`, then check with `which git`.
- [x] When `origin` is on GitHub, `init` reports a missing or logged-out `gh`, with the fix: install it, or run `gh auth login`.
- [x] Failed checks never stop `init`: it still writes its files.
- [x] `init` ends with a numbered "Next steps" list containing only what's left: each unresolved check, putting the token in `.sandcastle/.env`, adding rules to `.sandcastle/CODING_STANDARDS.md`, writing the first Issues, and installing `land-done` (link to the README section).
- [x] With `--non-interactive`, the checks and the "Next steps" list still print, and nothing is asked.
- [x] Tests cover each check failing, all checks passing, and the list leaving out what's already done.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 40 input, 17,017 output, 63,920 cache creation, 1,158,031 cache read; Review Session 14 input, 3,913 output, 44,597 cache creation, 329,817 cache read.

**Review Session: Non-critical Findings**

- The token step only counts a credential in .sandcastle/.env (resolveAuth(repoDir, {})). A user with CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY in their shell, which Runs also accept, is still told to set up the token. The comment 'that is where Runs look first' explains why the shell variable would work too.
- In setupLeft, the long inline check for whether the Project Coding Standards has any rules could be a small named helper, e.g. hasProjectRules.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-05-2026-12-14T15-04-52-900Z.log`).

Usage: Body writer 2 input, 1,434 output, 38,348 cache creation, 12,015 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/42
