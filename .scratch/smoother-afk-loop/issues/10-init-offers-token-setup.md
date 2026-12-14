# 10: `init` offers to set up the token

Status: ready-for-agent
Blocked by: 05

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 8–9)

**What to build:** Today the user runs `claude setup-token` by hand and pastes the token into `.sandcastle/.env` as `CLAUDE_CODE_OAUTH_TOKEN=...`. Have `init` offer to do it. The implementation and the tests never need a real token: `claude setup-token` runs through the host dependency from Issue 05, and tests fake it.

- [ ] When `.sandcastle/.env` doesn't exist, `init` asks whether to set up the token now. The default is no.
- [ ] On yes, it runs `claude setup-token` interactively through the host dependency, takes the token, and writes `.sandcastle/.env` with `CLAUDE_CODE_OAUTH_TOKEN=<token>`.
- [ ] The file is created readable and writable only by the user (mode 0600).
- [ ] The token never appears in `init`'s output, its logs, or an error message.
- [ ] An existing `.sandcastle/.env` is never read, overwritten, or appended to, and nothing is asked.
- [ ] When `claude setup-token` fails or is cancelled, `init` writes no `.env`, and the token step stays in the "Next steps" list.
- [ ] With `--non-interactive`, nothing is asked or run.
- [ ] Tests, using the fake host, cover: accepted, declined, `.env` already present, setup failing, non-interactive, the file mode, and the token never being logged.
- [ ] `npm run check` passes.

## Comments
