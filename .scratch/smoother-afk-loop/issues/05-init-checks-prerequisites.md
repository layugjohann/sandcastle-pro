# 05: `init` checks prerequisites and ends with "Next steps"

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 3–7, 17, 18)

**What to build:** Today a new user has to read the README's Requirements list and find missing prerequisites partway through: Apple's `/usr/bin/git` is blocked by Seatbelt, and `gh` may not be logged in. Make `init` check the machine itself, and end with a numbered list of exactly what's left to do.

First, a prefactor: replace `initProject`'s `ghAuthenticated` dependency with one injected host dependency. It covers everything `init` asks of the machine: the Node version, the path of `git` on `PATH`, and whether `gh` is logged in. Later Issues extend it with GitHub's delete-head-branches setting (07) and `claude setup-token` (10). Production uses real commands, and tests pass a fake.

- [ ] `initProject` takes a single host dependency in place of `ghAuthenticated`, and the existing `init` tests use a fake host.
- [ ] `init` reports a Node version below 20, with the fix.
- [ ] On macOS, `init` reports when `git` on `PATH` is `/usr/bin/git`, with the fix: `brew install git`, then check with `which git`.
- [ ] When `origin` is on GitHub, `init` reports a missing or logged-out `gh`, with the fix: install it, or run `gh auth login`.
- [ ] Failed checks never stop `init`: it still writes its files.
- [ ] `init` ends with a numbered "Next steps" list containing only what's left: each unresolved check, putting the token in `.sandcastle/.env`, adding rules to `.sandcastle/CODING_STANDARDS.md`, writing the first Issues, and installing `land-done` (link to the README section).
- [ ] With `--non-interactive`, the checks and the "Next steps" list still print, and nothing is asked.
- [ ] Tests cover each check failing, all checks passing, and the list leaving out what's already done.
- [ ] `npm run check` passes.

## Comments
