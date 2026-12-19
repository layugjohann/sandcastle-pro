# 03: Add headline

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/57
Blocked by: 01, 02

Spec: `.scratch/afk-loop-mock/spec.md` (user story 3)

**What to build:** Export `headline(text: string): string` from `src/mock-text.ts`. It returns `titleCase(text)` cut to at most 10 characters, with no trailing space.

- [ ] `headline("the quick brown fox")` returns `"The Quick Brown Fox"`.
- [ ] Tests in `test/mock-text.test.ts` cover it.

## Comments

Usage: Implementer 6 input, 1,005 output, 10,680 cache creation, 54,447 cache read; Review Session 4 input, 745 output, 11,168 cache creation, 34,729 cache read.

**Review Session: Spec disagreement (not acted on)**

- Issue 03 is self-contradictory: it says headline returns titleCase(text) cut to at most 10 characters, but its first acceptance criterion says headline("the quick brown fox") returns "The Quick Brown Fox" (19 characters). Both cannot hold. The Implementer followed the 10-character rule, so the code returns "The Quick" and the test asserts that, which breaks the stated acceptance criterion. The human needs to decide which one is right.

**Base Issue merged**: this Issue was stacked on Issue 02's branch `issue/02-title-case`, whose work is now on the target branch `mock/afk-loop-test`, and nothing is awaiting merge. The Run removed the `Stacked on:` line and started it from `mock/afk-loop-test`.

**Implementer skipped**: issue/03-headline already has 1 commit ahead of mock/afk-loop-test, so the Run skips the Implementer and goes straight to the Review Session and the Gate.

Usage: Review Session 2 input, 738 output, 11,032 cache creation, 12,023 cache read.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-03-2026-12-19T10-40-10-004Z.log`).

Usage: Body writer 2 input, 784 output, 15,582 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/57
