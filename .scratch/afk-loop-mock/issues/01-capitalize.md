# 01: Add capitalize

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/54

Spec: `.scratch/afk-loop-mock/spec.md` (user story 1)

**What to build:** Export `capitalize(word: string): string` from `src/mock-text.ts`. It upper-cases the first character and leaves the rest unchanged.

- [ ] `capitalize("hello")` returns `"Hello"`; `capitalize("")` returns `""`.
- [ ] Tests in `test/mock-text.test.ts` cover it.

## Comments

Usage: Implementer 8 input, 754 output, 10,736 cache creation, 77,841 cache read; Review Session 4 input, 335 output, 11,409 cache creation, 34,652 cache read.

**Review Session: Non-critical Findings**

- test/mock-text.test.ts: the 'leaves the rest unchanged' test uses input "hELLO" (expected "HELLO"), which is easy to misread. A clearer input such as "hELLO wORLD" would make the intent obvious.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-01-2026-12-19T10-24-47-983Z.log`).

Usage: Body writer 2 input, 537 output, 15,407 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/54
