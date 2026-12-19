# 03: Add headline

Status: ready-for-agent
Blocked by: 01, 02

Spec: `.scratch/afk-loop-mock/spec.md` (user story 3)

**What to build:** Export `headline(text: string): string` from `src/mock-text.ts`. It returns `titleCase(text)` cut to at most 10 characters, with no trailing space.

- [ ] `headline("the quick brown fox")` returns `"The Quick Brown Fox"`.
- [ ] Tests in `test/mock-text.test.ts` cover it.
