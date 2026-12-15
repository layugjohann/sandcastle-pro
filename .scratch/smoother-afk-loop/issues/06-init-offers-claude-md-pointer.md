# 06: `init` offers the `CLAUDE.md` pointer

Status: ready-for-agent
Blocked by: 05

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 10–12)

**What to build:** `init` writes `docs/agents/sandcastle-pro-issues.md`, but nothing in a project's `CLAUDE.md` points to it. On discovered-ai-tool, `CLAUDE.md` pointed to the generic `docs/agents/issue-tracker.md`, and the Issue 09 Implementer read that to work out how to write its comment. Have `init` offer to add the pointer.

- [x] When `CLAUDE.md` exists and doesn't already mention `docs/agents/sandcastle-pro-issues.md`, `init` asks whether to append one line pointing to it. The default is no.
- [x] On yes, it appends the line and changes nothing else in the file. On no, the line goes into the "Next steps" list instead.
- [x] When the pointer is already there, or there is no `CLAUDE.md`, nothing is asked. With no `CLAUDE.md`, the "Next steps" list mentions the doc.
- [x] With `--non-interactive`, nothing is asked or appended.
- [x] The README's `init` section says it "never overwrites a file, and may append to one with your OK".
- [x] Tests cover yes, no, already present, no `CLAUDE.md`, and non-interactive.
- [x] `npm run check` passes.

## Comments
