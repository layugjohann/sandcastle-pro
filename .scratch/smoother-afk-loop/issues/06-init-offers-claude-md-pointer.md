# 06: `init` offers the `CLAUDE.md` pointer

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/45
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

Usage: Implementer 24 input, 8,525 output, 45,334 cache creation, 515,587 cache read; Review Session 8 input, 1,886 output, 29,546 cache creation, 129,130 cache read.

**Review Session: Non-critical Findings**

- src/init.ts: removing ISSUE_FORMAT_DOC from its old place left two blank lines in a row just before `const ISSUE_FORMAT`.
- test/init.test.ts, non-interactive CLAUDE.md case: `expect(output.join("\n")).not.toMatch(/\[y\/N\]/)` can never fail, because questions go to `ask`, not `log`. It proves nothing about whether a question was asked. The other checks in that test (CLAUDE.md unchanged, Next steps lists the line) do test the behaviour.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-06-2026-12-15T07-57-05-623Z.log`).

Usage: Body writer 2 input, 1,255 output, 28,272 cache creation, 12,013 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/45
