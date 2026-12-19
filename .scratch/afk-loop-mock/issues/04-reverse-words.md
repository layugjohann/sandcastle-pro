# 04: Add reverseWords

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/56
Stacked on: issue/02-title-case

Spec: `.scratch/afk-loop-mock/spec.md` (user story 4)

**What to build:** Export `reverseWords(text: string): string` from `src/mock-text.ts`. Words are separated by single spaces.

- [ ] `reverseWords("one two three")` returns `"three two one"`.
- [ ] Tests in `test/mock-text.test.ts` cover it.

## Comments

Usage: Implementer 8 input, 717 output, 10,483 cache creation, 76,821 cache read; Review Session 2 input, 374 output, 10,653 cache creation, 12,023 cache read.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-04-2026-12-19T10-37-23-326Z.log`).

Usage: Body writer 2 input, 684 output, 15,263 cache creation, 12,023 cache read.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/56

Stacked on Base Issue 02: this Pull Request targets `issue/02-title-case`, the branch of https://github.com/layugjohann/sandcastle-pro/pull/55. Merge that Pull Request first.
