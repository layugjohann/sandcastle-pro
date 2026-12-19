# Mock: text helpers (AFK loop test)

Throwaway feature for testing the AFK loop. It lives only on the `mock/afk-loop-test` branch and is never merged into `main`.

User stories:

1. As a caller, I want `capitalize(word)` to upper-case the first letter, so that I can format names.
2. As a caller, I want `titleCase(text)` to capitalize every word, so that I can format titles.
3. As a caller, I want `headline(text)` to give a title-cased headline, so that I can show short titles.
4. As a caller, I want `reverseWords(text)` to reverse the word order, so that I can show text backwards.

All code goes in `src/mock-text.ts`, with tests in `test/mock-text.test.ts`.
