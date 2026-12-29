import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GATE_EXIT, runGateCommand, runWorkflow } from "../src/index.js";
import { createTempRepo, fakeAgent, git, issueFile, useTempHome, type TempRepo } from "./helpers.js";

useTempHome();

describe("sandcastle-pro gate", () => {
  let repo: TempRepo;
  let output: string[];
  let errors: string[];
  const log = (line: string) => output.push(line);
  const error = (line: string) => errors.push(line);
  const ISSUE = ".scratch/feature/issues/01-thing.md";

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    errors = [];
    repo.write(".gitignore", ".sandcastle/logs/\n");
    repo.write(ISSUE, issueFile({ title: "01: Thing", status: "ready-for-agent" }));
    repo.commitAll("setup");
  });
  afterEach(() => repo.cleanup());

  function configure(gate: string[]): void {
    repo.write("sandcastle-pro.config.json", JSON.stringify({ gate }));
    repo.commitAll("config");
  }

  const gateLogs = () => readdirSync(join(repo.dir, ".sandcastle/logs"));
  const state = () => ({
    head: git(repo.dir, "rev-parse", "HEAD"),
    branches: git(repo.dir, "branch", "--list"),
    status: git(repo.dir, "status", "--porcelain"),
    issue: repo.read(ISSUE),
  });

  it("runs every command in order in the checkout's root, exits 0 and saves the log", async () => {
    configure(["pwd > order.txt", "echo second >> order.txt", "echo ALL-GOOD"]);
    mkdirSync(join(repo.dir, "sub"));
    const before = state();

    const code = await runGateCommand({ cwd: join(repo.dir, "sub"), log, error });

    expect(code).toBe(GATE_EXIT.passed);
    expect(code).toBe(0);
    const order = repo.read("order.txt").split("\n");
    expect(order[1]).toBe("second");
    expect(order[0]).toMatch(new RegExp(`${repo.dir.split("/").pop()}$`));
    const logs = gateLogs();
    expect(logs).toHaveLength(1);
    const saved = repo.read(`.sandcastle/logs/${logs[0]}`);
    expect(saved).toContain("Gate passed");
    expect(saved).toContain("$ echo ALL-GOOD\nALL-GOOD\n(exit code 0)");
    expect(output.join("\n")).toContain(`.sandcastle/logs/${logs[0]}`);
    expect(output.join("\n")).toContain("ALL-GOOD");
    expect(output.join("\n")).not.toMatch(/uncommitted/);
    expect(errors).toEqual([]);
    // Nothing committed, no branch, no Issue file changed: only the file the Gate's own command wrote.
    expect(state()).toEqual({ ...before, status: "?? order.txt" });
  });

  it("stops at the first failure, exits 1 and names the failing command last", async () => {
    configure(["echo first", "echo BROKEN && exit 3", "echo NEVER-RUN"]);
    const before = state();

    const code = await runGateCommand({ cwd: repo.dir, log, error });

    expect(code).toBe(1);
    expect(output.at(-1)).toBe("Gate failed: `echo BROKEN && exit 3` exited with code 3.");
    expect(output.join("\n")).toContain("BROKEN");
    expect(output.join("\n")).not.toContain("NEVER-RUN");
    const logs = gateLogs();
    expect(logs).toHaveLength(1);
    const saved = repo.read(`.sandcastle/logs/${logs[0]}`);
    expect(saved).toContain("Gate failed");
    expect(saved).toContain("(exit code 3)");
    expect(saved).not.toContain("NEVER-RUN");
    expect(output.join("\n")).toContain(`.sandcastle/logs/${logs[0]}`);
    expect(state()).toEqual(before);
  });

  it("with no config, gives a Run's message and exits with neither 0 nor 1", async () => {
    const code = await runGateCommand({ cwd: repo.dir, log, error });
    const runError = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir) }).then(
      () => undefined,
      (e: Error) => e.message,
    );

    expect(code).toBe(GATE_EXIT.error);
    expect([0, 1]).not.toContain(code);
    expect(runError).toMatch(/No sandcastle-pro\.config\.json/);
    expect(errors).toEqual([runError]);
    expect(output).toEqual([]);
  });

  it("with an invalid config, gives a Run's message and exits with neither 0 nor 1", async () => {
    repo.write("sandcastle-pro.config.json", JSON.stringify({ gate: [] }));
    repo.commitAll("bad config");
    const code = await runGateCommand({ cwd: repo.dir, log, error });
    const runError = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir) }).then(
      () => undefined,
      (e: Error) => e.message,
    );

    expect(code).toBe(GATE_EXIT.error);
    expect(errors).toEqual([runError]);
    expect(runError).toMatch(/"gate" must be a non-empty list/);
  });

  it("with uncommitted changes, says so and runs the Gate on them", async () => {
    configure(["cat work.txt"]);
    repo.write("work.txt", "UNCOMMITTED-WORK\n");
    repo.write("README.md", "# edited\n");

    const code = await runGateCommand({ cwd: repo.dir, log, error });

    expect(code).toBe(0);
    expect(output[0]).toMatch(/uncommitted changes/);
    expect(output.join("\n")).toContain("UNCOMMITTED-WORK");
    expect(repo.read(`.sandcastle/logs/${gateLogs()[0]}`)).toMatch(/with uncommitted changes/);
    // The changes stay as they were: nothing was committed or stashed.
    expect(git(repo.dir, "status", "--porcelain").split("\n").map((l) => l.trim()).sort()).toEqual(["?? work.txt", "M README.md"]);
  });
});
