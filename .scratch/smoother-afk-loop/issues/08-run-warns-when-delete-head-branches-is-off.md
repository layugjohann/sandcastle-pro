# 08: A Run warns when delete-head-branches is off

Status: awaiting-merge
Pull Request: https://github.com/layugjohann/sandcastle-pro/pull/43
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 39–40)

**What to build:** With stacking on and GitHub's "Automatically delete head branches" off, merging the bottom Pull Request leaves the next one targeting a branch that's already merged, so its merge never reaches the target branch. Warn at the start of the Run, before any Issue is built. A Run only reads the setting. Changing it is left to `init` (Issue 07), with the user's OK.

- [x] `Publisher` gains one read-only method that reports whether the repo deletes head branches on merge: on, off, or unknown.
- [x] With `stack` set to `true` or `"run"`, a Run calls it once at start. When it reports off, the Run logs a warning that names the setting and its path (Settings → General → Pull Requests), then carries on.
- [x] When the method reports unknown (for example, `gh` fails), the Run logs that it couldn't check, then carries on.
- [x] With `stack: false`, the method isn't called.
- [x] A Run never changes the setting.
- [x] Tests in the existing Run tests, using a fake `Publisher`, cover on, off, unknown, and stacking off.
- [x] `npm run check` passes.

## Comments

Usage: Implementer 32 input, 6,922 output, 59,140 cache creation, 532,652 cache read; Review Session 8 input, 1,865 output, 25,375 cache creation, 119,038 cache read.

**Review Session: Non-critical Findings**

- createGitHubPublisher's deletesHeadBranches uses a bare catch that drops the gh error, so the Run's "couldn't check" warning doesn't say why (for example gh not logged in, or no GitHub remote). The Issue's wording is met, but the Preset standard asks for errors to be passed on with a message naming the problem rather than swallowed. Passing the reason through (for example as an extra field, or by logging the detail) would make the unknown case actionable.

**Gate passed**: every command exited 0 (log: `.sandcastle/logs/gate-08-2026-12-14T15-11-38-844Z.log`).

Usage: Body writer 2 input, 1,201 output, 25,907 cache creation, 12,015 cache read.

**Body writer**: The body writer did not write this body, because it returned no body. This is the plain body the host builds.

**Pull Request opened**: https://github.com/layugjohann/sandcastle-pro/pull/43
