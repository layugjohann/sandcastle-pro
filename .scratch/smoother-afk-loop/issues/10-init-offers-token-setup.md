# 10: `init` offers to set up the token

Status: ready-for-agent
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
