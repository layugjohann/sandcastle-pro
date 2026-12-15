# 10: `init` offers to set up the token

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/47
Blocked by: 05

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 8–9)

**What to build:** Today the user runs `claude setup-token` by hand and pastes the token into `.sandcastle/.env` as `CLAUDE_CODE_OAUTH_TOKEN=...`. Have `init` offer to do it. The implementation and the tests never need a real token: `claude setup-token` runs through the host dependency from Issue 05, and tests fake it.

- [x] When `.sandcastle/.env` doesn't exist, `init` asks whether to set up the token now. The default is no.
- [x] On yes, it runs `claude setup-token` interactively through the host dependency, takes the token, and writes `.sandcastle/.env` with `CLAUDE_CODE_OAUTH_TOKEN=<token>`.
- [x] The file is created readable and writable only by the user (mode 0600).
- [x] The token never appears in `init`'s output, its logs, or an error message.
- [x] When `.sandcastle/.env` already exists, the token offer is not made: it never reads, overwrites or appends to that file, and nothing is asked. (The "Next steps" check from Issue 05 may still read it to tell whether a token is set.)
- [x] When `claude setup-token` fails or is cancelled, `init` writes no `.env`, and the token step stays in the "Next steps" list.
- [x] With `--non-interactive`, nothing is asked or run.
- [x] Tests, using the fake host, cover: accepted, declined, `.env` already present, setup failing, non-interactive, the file mode, and the token never being logged.
- [x] `npm run check` passes.

## Comments

- The token offer comes after the files are written and before the `CLAUDE.md` pointer offer, as the Spec orders them. The offer itself never reads an existing `.sandcastle/.env`. The existing "Next steps" check still reads it, as before this Issue, to decide whether the token step is left. That check only looks at whether a credential is there and never prints it.
- The real host runs `claude setup-token` with the terminal as its input and its output piped through `init`. The output is shown with the token replaced by `<token hidden>`, and the token is taken from it. Ctrl-C cancels only the command. The prompt stops reading the terminal between questions, so `claude` gets the user's keys. I checked this against a fake `claude` script, not the real one. Review Session: piped output may be wrapped at a fixed width (80 columns), which a token is longer than. Before this fix, `init` would have saved only the token's first line and shown the rest. Now a token whose next line holds only token characters counts as wrapped: no piece of it is shown, `init` writes no `.env`, and the token step stays in "Next steps". Whether the real command wraps the token is unverified, so one manual try before merging is still worth it.

Usage: Implementer 62 input, 17,014 output, 84,100 cache creation, 1,523,325 cache read; Review Session 40 input, 17,085 output, 54,094 cache creation, 998,785 cache read.

**Review Session: Non-critical Findings**

- The real host's token hiding and taking (systemHost.setupToken in src/host.ts: hold-back of partial tokens, ANSI stripping, wrapped-token detection) has no automated tests. Only the fake host is tested. A test with a fake `claude` script on PATH would cover it.

**Review Session: Spec disagreement (not acted on)**

- Issue 10 says an existing .sandcastle/.env is 'never read'. The 'Next steps' check from Issue 05 (setupLeft, through resolveAuth) still reads it to decide whether the token step is left, which user story 17 requires. The offer itself never reads it. The Issue wording should probably limit 'never read' to the token offer.

**Implementer skipped**: issue/10-init-offers-token-setup already has 2 commits ahead of main, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 30 input, 10,158 output, 45,281 cache creation, 717,927 cache read.

**Review Session: Non-critical Findings**

- The real host's token handling in src/host.ts (holding back partial tokens, stripping ANSI codes, detecting wrapped tokens, SIGINT handling) has no automated tests. Only the fake host is tested. It works when checked by hand against a fake `claude` script on PATH, and that script could become a test.
- The regexes in src/host.ts (GAP, SHOWN_TOKEN, OPEN_TOKEN, PARTIAL_TOKEN, WRAPPED_REST, ANSI, KEPT_AROUND_TOKEN) are hard to read, and the escape-code pattern is written twice (inside GAP and as ANSI). Building them from one shared escape-code source would make them easier to maintain.
- Whether the real `claude setup-token` wraps the token at 80 columns when its output is piped is unverified. If it does, the offer always refuses the token safely (no .env, the token stays in Next steps) but never succeeds. Needs one manual try before merging.

**Review Session: Spec disagreement (not acted on)**

- The Issue checklist line in the branch's issue file still says an existing .sandcastle/.env is 'never read', while the Issue now limits that to the token offer. The Next steps check (setupLeft via resolveAuth) still reads the file, as user story 17 requires. The behaviour matches the newer wording; only the checked-off line in the issue file is outdated.

**Implementer skipped**: issue/10-init-offers-token-setup already has 5 commits ahead of main, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 12 input, 2,610 output, 33,331 cache creation, 227,359 cache read.

**Review Session: Non-critical Findings**

- The real host's token handling in src/host.ts (holding back partial tokens, stripping ANSI codes, detecting wrapped tokens, SIGINT handling) has no automated tests; only the fake host is tested. A fake `claude` script on PATH works as a check (I ran one by hand: the token was taken and the output showed `<token hidden>`) and could become a test.
- The regexes in src/host.ts (GAP, SHOWN_TOKEN, OPEN_TOKEN, PARTIAL_TOKEN, WRAPPED_REST, ANSI, KEPT_AROUND_TOKEN) are hard to read, and the escape-code pattern is written twice (in GAP and in ANSI). Building them from one shared source would be easier to maintain.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-10-2026-12-15T17-00-46-004Z.log`).

Usage: Body writer 2 input, 1,436 output, 32,488 cache creation, 12,013 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/47
