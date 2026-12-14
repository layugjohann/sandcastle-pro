# 08: A Run warns when delete-head-branches is off

Status: ready-for-agent
Blocked by: None

Spec: `.scratch/smoother-afk-loop/spec.md` (user stories 39–40)

**What to build:** With stacking on and GitHub's "Automatically delete head branches" off, merging the bottom Pull Request leaves the next one targeting a branch that's already merged, so its merge never reaches the target branch. Warn at the start of the Run, before any Issue is built. A Run only reads the setting. Changing it is left to `init` (Issue 07), with the user's OK.

- [ ] `Publisher` gains one read-only method that reports whether the repo deletes head branches on merge: on, off, or unknown.
- [ ] With `stack` set to `true` or `"run"`, a Run calls it once at start. When it reports off, the Run logs a warning that names the setting and its path (Settings → General → Pull Requests), then carries on.
- [ ] When the method reports unknown (for example, `gh` fails), the Run logs that it couldn't check, then carries on.
- [ ] With `stack: false`, the method isn't called.
- [ ] A Run never changes the setting.
- [ ] Tests in the existing Run tests, using a fake `Publisher`, cover on, off, unknown, and stacking off.
- [ ] `npm run check` passes.

## Comments
