import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { git, issueFile, writeFile } from "./helpers.js";

/** The `land-done` script exactly as the README documents it. */
function scriptFromReadme(): string {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const section = readme.indexOf("### Optional helper: `land-done`");
  expect(section).toBeGreaterThanOrEqual(0);
  const match = /```sh\n([\s\S]*?)```/.exec(readme.slice(section));
  expect(match).not.toBeNull();
  return match![1]!;
}

const ISSUES = ".scratch/feature/issues";

function configure(dir: string): void {
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "commit.gpgsign", "false");
}

let root: string;
let origin: string;
let repo: string;
let script: string;

/** Issue files 01–05 and 07–10, committed with `ready-for-agent` and pushed. */
const NUMBERS = ["01", "02", "03", "04", "05", "07", "08", "09", "10"];
const path = (n: string) => `${ISSUES}/${n}-issue-${n}.md`;

function setStatus(n: string, status: string): void {
  writeFile(repo, path(n), issueFile({ title: `${n}: Issue ${n}`, status }));
}

function landDone(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("sh", [script, ...args], { cwd: repo, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function changedFiles(): string[] {
  return git(repo, "diff", "--name-only").split("\n").filter(Boolean).sort();
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sandcastle-pro-land-done-"));
  script = join(root, "land-done");
  writeFileSync(script, scriptFromReadme());
  origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  const seed = join(root, "seed");
  git(root, "clone", "-q", origin, seed);
  configure(seed);
  for (const n of NUMBERS) writeFile(seed, path(n), issueFile({ title: `${n}: Issue ${n}`, status: "ready-for-agent" }));
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "Plan Issues");
  git(seed, "push", "-q", "-u", "origin", "main");
  repo = join(root, "repo");
  git(root, "clone", "-q", origin, repo);
  configure(repo);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("land-done", () => {
  it("commits and pushes only the done Issues when a non-done Issue sorts last", () => {
    for (const n of ["01", "02", "03", "04", "05"]) setStatus(n, "done");
    for (const n of ["07", "08"]) setStatus(n, "awaiting-merge");
    for (const n of ["09", "10"]) setStatus(n, "ready-for-human");

    const result = landDone();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Mark Issues 01, 02, 03, 04, 05 as done");
    expect(git(origin, "log", "-1", "--format=%s", "main")).toBe("Mark Issues 01, 02, 03, 04, 05 as done");
    expect(git(origin, "show", "--name-only", "--format=", "main").split("\n").sort()).toEqual(
      ["01", "02", "03", "04", "05"].map(path),
    );
    expect(changedFiles()).toEqual(["07", "08", "09", "10"].map(path));
  });

  it("uses the singular message for one done Issue", () => {
    setStatus("03", "done");
    setStatus("10", "awaiting-merge");

    const result = landDone();

    expect(result.status).toBe(0);
    expect(git(origin, "log", "-1", "--format=%s", "main")).toBe("Mark Issue 03 as done");
    expect(changedFiles()).toEqual([path("10")]);
  });

  it("exits 0 with a message when there are no done Issues", () => {
    setStatus("07", "awaiting-merge");
    const before = git(origin, "rev-parse", "main");

    const result = landDone();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("land-done: no done Issues to commit.");
    expect(git(origin, "rev-parse", "main")).toBe(before);
    expect(changedFiles()).toEqual([path("07")]);
  });

  it("exits 0 with a message when no Issue file changed", () => {
    const result = landDone();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("land-done: no done Issues to commit.");
  });

  it("refuses to run off the default branch", () => {
    git(repo, "checkout", "-q", "-b", "issue/01-issue-01");
    setStatus("01", "done");
    const before = git(repo, "rev-parse", "HEAD");

    const result = landDone();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("land-done: on 'issue/01-issue-01', not 'main'.");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(changedFiles()).toEqual([path("01")]);
  });

  it("keeps the commit and prints the recovery when the push is rejected", () => {
    const other = join(root, "other");
    git(root, "clone", "-q", origin, other);
    configure(other);
    writeFile(other, "merged.txt", "merged\n");
    git(other, "add", "-A");
    git(other, "commit", "-q", "-m", "Merge pull request");
    git(other, "push", "-q");
    const remote = git(origin, "rev-parse", "main");
    const before = git(repo, "rev-parse", "HEAD");
    setStatus("01", "done");

    const result = landDone();

    expect(result.status).toBe(1);
    expect(result.stdout).toContain("Mark Issue 01 as done");
    expect(result.stderr).toContain("the commit was made");
    expect(result.stderr).toMatch(/git pull --rebase --autostash.*then.*git push/);
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Mark Issue 01 as done");
    expect(git(repo, "rev-parse", "HEAD^")).toBe(before);
    expect(git(origin, "rev-parse", "main")).toBe(remote);
  });
});

describe("land-done --branch", () => {
  const SPEC = "spec/v1";

  /** Pushes `spec/v1` to origin from another clone, so that it exists there and moves on independently. */
  function pushSpecBranchFromOther(change?: string): string {
    const other = join(root, "other");
    git(root, "clone", "-q", origin, other);
    configure(other);
    git(other, "checkout", "-q", "-b", SPEC);
    if (change) {
      writeFile(other, change, "change\n");
      git(other, "add", "-A");
      git(other, "commit", "-q", "-m", "Merge pull request");
    }
    git(other, "push", "-q", "origin", SPEC);
    return git(origin, "rev-parse", SPEC);
  }

  it("commits the done Issues and pushes them to the named branch, which has no upstream", () => {
    git(repo, "checkout", "-q", "-b", SPEC);
    setStatus("01", "done");
    setStatus("02", "done");
    setStatus("07", "awaiting-merge");
    const main = git(origin, "rev-parse", "main");

    const result = landDone("--branch", SPEC);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`land-done: pushed to '${SPEC}'.`);
    expect(git(origin, "log", "-1", "--format=%s", SPEC)).toBe("Mark Issues 01, 02 as done");
    expect(git(origin, "show", "--name-only", "--format=", SPEC).split("\n").sort()).toEqual(["01", "02"].map(path));
    expect(git(origin, "rev-parse", "main")).toBe(main);
    expect(changedFiles()).toEqual([path("07")]);
  });

  it("pushes to the named branch when it already exists on origin", () => {
    pushSpecBranchFromOther();
    git(repo, "fetch", "-q");
    git(repo, "checkout", "-q", SPEC);
    setStatus("03", "done");

    const result = landDone("--branch", SPEC);

    expect(result.status).toBe(0);
    expect(git(origin, "log", "-1", "--format=%s", SPEC)).toBe("Mark Issue 03 as done");
  });

  it("refuses when the named branch is not the one checked out, naming both", () => {
    setStatus("01", "done");
    const before = git(repo, "rev-parse", "HEAD");

    const result = landDone("--branch", SPEC);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`land-done: on 'main', not '${SPEC}'.`);
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(changedFiles()).toEqual([path("01")]);
  });

  it("still refuses a branch that is not the default one when no branch is named", () => {
    git(repo, "checkout", "-q", "-b", SPEC);
    setStatus("01", "done");
    const before = git(repo, "rev-parse", "HEAD");

    const result = landDone();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`land-done: on '${SPEC}', not 'main'.`);
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(changedFiles()).toEqual([path("01")]);
  });

  it.each([
    ["an unknown option", ["--force"]],
    ["a stray argument", ["spec/v1"]],
    ["--branch without a name", ["--branch"]],
    ["--branch with an empty name", ["--branch", ""]],
    ["--branch followed by an option", ["--branch", "--force"]],
  ])("fails with a usage line for %s and commits nothing", (_name, args) => {
    git(repo, "checkout", "-q", "-b", SPEC);
    setStatus("01", "done");
    const before = git(repo, "rev-parse", "HEAD");

    const result = landDone(...args);

    expect(result.status).not.toBe(0);
    expect(result.stderr.trim()).toBe("usage: land-done [--branch <name>]");
    expect(git(repo, "rev-parse", "HEAD")).toBe(before);
    expect(changedFiles()).toEqual([path("01")]);
  });

  it("keeps the commit and prints the recovery when the push to the named branch is rejected", () => {
    git(repo, "checkout", "-q", "-b", SPEC);
    const remote = pushSpecBranchFromOther("merged.txt");
    const before = git(repo, "rev-parse", "HEAD");
    setStatus("01", "done");

    const result = landDone("--branch", SPEC);

    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("Mark Issue 01 as done");
    expect(result.stderr).toContain("the commit was made");
    expect(result.stderr).toMatch(/git pull --rebase --autostash.*then.*git push/);
    expect(git(repo, "log", "-1", "--format=%s")).toBe("Mark Issue 01 as done");
    expect(git(repo, "rev-parse", "HEAD^")).toBe(before);
    expect(git(origin, "rev-parse", SPEC)).toBe(remote);
  });
});
