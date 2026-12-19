# 02: Add titleCase

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/55
Blocked by: 01
Stacked on: issue/01-capitalize

Spec: `.scratch/afk-loop-mock/spec.md` (user story 2)

**What to build:** Export `titleCase(text: string): string` from `src/mock-text.ts`, built on `capitalize`. Words are separated by single spaces.

- [ ] `titleCase("the quick fox")` returns `"The Quick Fox"`.
- [ ] Tests in `test/mock-text.test.ts` cover it.

## Comments

Usage: Implementer 8 input, 675 output, 9,989 cache creation, 76,216 cache read; Review Session 4 input, 428 output, 11,156 cache creation, 34,715 cache read.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-02-2026-12-19T10-30-05-448Z.log`).

Usage: Body writer 2 input, 716 output, 15,574 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/55

Stacked on Base Issue 01: this Pull Request targets `issue/01-capitalize`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/54. Merge that Pull Request first.
