# 02: Agents leave browser checks to the human

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 43–45)

**What to build:** Browsers can't launch in the native sandbox on macOS. Chromium fails with `bootstrap_check_in … Permission denied`, because Sandcastle's Seatbelt profile allows only a fixed list of Mach-port lookups and the Preset can't change it (ADR 0001: a Preset on Sandcastle, not a fork). On discovered-ai-tool, the Implementers on Issues 06 and 09 each spent about 8 calls trying Chromium, then Firefox, then WebKit, and the Issue 06 Review Session tried again. Screenshot evidence was missing at review, and three bugs only showed up outside the sandbox.

Tell the agents so they stop trying. Give projects a way to get screenshots anyway.

- [ ] Under the native sandbox, the "Sandbox" section of both the Implementer and Review Session prompts says browsers can't launch there. It tells the agent to leave screenshot and visual checks to the human, and to say so in its comment. The wording is positive, and the section stays short (about 6 lines at most).
- [ ] Under the Docker sandbox, neither prompt gets this line.
- [ ] The prompt tests assert the key rule, not exact phrasing, in the same style as the Issue 18 and 19 prompt tests.
- [ ] The README says the Gate runs on the host, not in the sandbox (ADR 0002). A project can therefore add a screenshot command to its `gate`, or put visual checks in their own `ready-for-human` Issue.
- [ ] `npm run check` passes.

## Comments
