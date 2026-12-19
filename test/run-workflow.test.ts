import { chmodSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Agent, type Config, type DeleteHeadBranches, type StackMode, loadCodingStandards, PERSONAL_CODING_STANDARDS, PROJECT_CODING_STANDARDS, runWorkflow } from "../src/index.js";
import {
  configWithGate,
  createTempRepo,
  fakeAgent,
  fakePublisher,
  git,
  issueFile,
  useTempHome,
  writeFile,
  type TempRepo,
} from "./helpers.js";

const ISSUES = ".scratch/feature/issues";

const home = useTempHome();

function statusOf(repo: TempRepo, file: string): string | undefined {
  return /^Status:\s*(\S+)/m.exec(repo.read(`${ISSUES}/${file}`))?.[1];
}

describe("Run Workflow", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n\nSPEC-BODY-MARKER\n");
  });
  afterEach(() => repo.cleanup());

  it("takes the lowest-numbered ready Issue to awaiting-merge on its own branch", async () => {
    repo.write("GLOSSARY.md", "# Glossary\n\nGLOSSARY-MARKER\n");
    repo.write(`${ISSUES}/02-later-work.md`, issueFile({ title: "02: Later work", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/03-not-ready.md`, issueFile({ title: "03: Not ready", status: "needs-triage" }));
    repo.write(
      `${ISSUES}/05-other.md`,
      issueFile({ title: "05: Other", status: "ready-for-agent" }),
    );
    repo.write(
      `${ISSUES}/01-first-slice.md`,
      issueFile({ title: "01: First slice", status: "needs-info" }),
    );
    repo.commitAll("add issues");
    const mainBefore = git(repo.dir, "rev-parse", "main");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true", "test -f feature.txt"]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(statusOf(repo, "02-later-work.md")).toBe("awaiting-merge");
    expect(statusOf(repo, "05-other.md")).toBe("ready-for-agent");
    expect(statusOf(repo, "01-first-slice.md")).toBe("needs-info");

    // Commits land on the Issue's branch; the target branch is untouched.
    expect(git(repo.dir, "rev-parse", "main")).toBe(mainBefore);
    expect(git(repo.dir, "log", "--format=%s", "main..issue/02-later-work")).toBe("fake agent: implement issue");
    expect(git(repo.dir, "branch", "--show-current")).toBe("main");

    // The Implementer starts with the Issue, its Spec, the glossary and the Gate commands it must pass.
    const call = agent.calls[0]!;
    expect(call.stage).toBe("implementer");
    expect(call.branch).toBe("issue/02-later-work");
    expect(call.prompt).toContain("02: Later work");
    expect(call.prompt).toContain("SPEC-BODY-MARKER");
    expect(call.prompt).toContain("GLOSSARY-MARKER");
    expect(call.prompt).toContain("true\ntest -f feature.txt");
    expect(call.model).toBe("claude-opus-5-5");
    expect(call.effort).toBe("medium");
    // The Run drives the Implementer's iterations itself, one Sandcastle iteration per call.
    expect(call.maxIterations).toBe(1);

    expect(output.join("\n")).toContain("issue/02-later-work");
  });

  it("sets the Issue to in-progress before the Implementer runs", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    let statusDuringRun: string | undefined;
    const agent = fakeAgent(repo.dir, { onCall: () => (statusDuringRun = statusOf(repo, "01-only.md")) });
    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(statusDuringRun).toBe("in-progress");
  });

  it("gives an Issue's Model line to both of its stages, and only to that Issue", async () => {
    repo.write(
      `${ISSUES}/01-cheap.md`,
      issueFile({ title: "01: Cheap", status: "ready-for-agent", extra: "Model: claude-haiku-5-5\n\nEasy work." }),
    );
    repo.write(`${ISSUES}/02-default.md`, issueFile({ title: "02: Default", status: "ready-for-agent" }));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), count: 2, log });

    expect(agent.calls.map((c) => [c.branch, c.stage, c.model])).toEqual([
      ["issue/01-cheap", "implementer", "claude-haiku-5-5"],
      ["issue/01-cheap", "review-session", "claude-haiku-5-5"],
      ["issue/02-default", "implementer", "claude-opus-5-5"],
      ["issue/02-default", "review-session", "claude-opus-5-5"],
    ]);
  });

  it("works without a GLOSSARY.md", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(statusOf(repo, "01-only.md")).toBe("awaiting-merge");
  });

  it("tells both stages where scratch files go and to leave browser checks to the human under the native sandbox, and neither under Docker", async () => {
    for (const sandbox of ["native", "docker"] as const) {
      const file = `01-${sandbox}.md`;
      repo.write(`${ISSUES}/${file}`, issueFile({ title: `01: ${sandbox}`, status: "ready-for-agent" }));
      repo.commitAll(`add ${sandbox} issue`);

      const agent = fakeAgent(repo.dir);
      await runWorkflow({ repoDir: repo.dir, agent, config: { ...configWithGate(["true"]), sandbox }, log });

      expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
      for (const { prompt } of agent.calls) {
        if (sandbox === "native") {
          expect(prompt).toMatch(/^## Sandbox$/m);
          expect(prompt).toContain("$TMPDIR");
          expect(prompt).toMatch(/browsers can't launch/i);
          expect(prompt).toMatch(/visual checks to the human.*say so/i);
        } else {
          expect(prompt).not.toMatch(/^## Sandbox$/m);
          expect(prompt).not.toMatch(/browser/i);
        }
      }
      // Out of the way, so the next sandbox's Run picks its own Issue.
      repo.write(`${ISSUES}/${file}`, issueFile({ title: `01: ${sandbox}`, status: "done" }));
      repo.commitAll(`finish ${sandbox} issue`);
    }
  });

  it("moves an Issue that fails the Gate to ready-for-human with the output in its comments, keeping its branch", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    await runWorkflow({
      repoDir: repo.dir,
      agent: fakeAgent(repo.dir),
      config: configWithGate(["echo FIRST-OK", "echo GATE-BOOM-MARKER && false"]),
      log,
    });

    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(comments).toContain("FIRST-OK");
    expect(comments).toContain("GATE-BOOM-MARKER");
    expect(git(repo.dir, "log", "--format=%s", "main..issue/01-only")).toBe("fake agent: implement issue");
  });

  it("logs every Gate command with its exit code and output under .sandcastle/logs, and names the log in the Issue", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["echo PASS-ONE", "echo PASS-TWO"]), log });

    expect(statusOf(repo, "01-only.md")).toBe("awaiting-merge");
    const logs = readdirSync(join(repo.dir, ".sandcastle/logs"));
    expect(logs).toHaveLength(1);
    const gateLog = repo.read(`.sandcastle/logs/${logs[0]}`);
    expect(gateLog).toMatch(/\$ echo PASS-ONE\nPASS-ONE\n\(exit code 0\)/);
    expect(gateLog).toMatch(/\$ echo PASS-TWO\nPASS-TWO\n\(exit code 0\)/);
    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(comments).toContain("**Gate passed**");
    expect(comments).toContain(`.sandcastle/logs/${logs[0]}`);
  });

  it("runs the Gate without the node_modules/.bin dirs npx adds to PATH, so a tool only found there fails it", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
    // What `npx sandcastle-pro` does: npm prepends the main checkout's node_modules/.bin to PATH.
    const bin = join(repo.dir, "node_modules/.bin");
    writeFile(repo.dir, "node_modules/.bin/only-in-main-checkout", "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, "only-in-main-checkout"), 0o755);
    const original = { PATH: process.env.PATH, npm_command: process.env.npm_command };
    process.env.PATH = `${bin}:${process.env.PATH}`;
    process.env.npm_command = "exec";
    try {
      const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["only-in-main-checkout"]), log });
      expect(result.issues.map((r) => r.outcome)).toEqual(["gate-failed"]);
    } finally {
      process.env.PATH = original.PATH;
      if (original.npm_command === undefined) delete process.env.npm_command;
      else process.env.npm_command = original.npm_command;
    }
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
  });

  it("runs the Gate commands in order and stops at the first failure", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
    const ranAfterFailure = join(repo.dir, "ran-after-failure");

    await runWorkflow({
      repoDir: repo.dir,
      agent: fakeAgent(repo.dir),
      config: configWithGate(["echo STEP-ONE", "echo STEP-TWO && false", `touch ${ranAfterFailure}`]),
      log,
    });

    expect(existsSync(ranAfterFailure)).toBe(false);
    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(comments.indexOf("STEP-ONE")).toBeGreaterThan(-1);
    expect(comments.indexOf("STEP-ONE")).toBeLessThan(comments.indexOf("STEP-TWO"));
  });

  it("processes exactly one Issue by default", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02: Second", status: "ready-for-agent" }));
    repo.commitAll("add issues");

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(statusOf(repo, "01-first.md")).toBe("awaiting-merge");
    expect(statusOf(repo, "02-second.md")).toBe("ready-for-agent");
  });

  it("processes up to N Issues one after another with count N", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02: Second", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/03-third.md`, issueFile({ title: "03: Third", status: "ready-for-agent" }));
    repo.commitAll("add issues");

    // Sequential: each Issue is already finished when the next one starts.
    const statusesAtSecondStart: (string | undefined)[] = [];
    const agent = fakeAgent(repo.dir, {
      onCall: (call) => {
        if (call.stage === "implementer" && call.branch === "issue/02-second") {
          statusesAtSecondStart.push(statusOf(repo, "01-first.md"));
        }
      },
    });
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), count: 2, log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge", "awaiting-merge"]);
    expect(statusOf(repo, "01-first.md")).toBe("awaiting-merge");
    expect(statusOf(repo, "02-second.md")).toBe("awaiting-merge");
    expect(statusOf(repo, "03-third.md")).toBe("ready-for-agent");
    expect(statusesAtSecondStart).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => `${c.stage} ${c.branch}`)).toEqual([
      "implementer issue/01-first",
      "review-session issue/01-first",
      "implementer issue/02-second",
      "review-session issue/02-second",
    ]);
  });

  it("stops before the next Issue when the Gate fails, even with count N", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02: Second", status: "ready-for-agent" }));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["false"]), count: 3, log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["gate-failed"]);
    expect(statusOf(repo, "01-first.md")).toBe("ready-for-human");
    expect(statusOf(repo, "02-second.md")).toBe("ready-for-agent");
    expect(git(repo.dir, "branch", "--list", "issue/02-second")).toBe("");
  });

  it("stops early when fewer than N Issues are ready", async () => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), count: 3, log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(output.join("\n")).toMatch(/no issue is ready/i);
  });

  it.each([0, -1, 1.5, Number.NaN])("rejects count %s before touching any Issue", async (count) => {
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");

    const agent = fakeAgent(repo.dir);
    await expect(runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), count, log })).rejects.toThrow(/count/);

    expect(agent.calls).toHaveLength(0);
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-agent");
  });

  it("exits cleanly with a message and changes nothing when no Issue is ready", async () => {
    repo.write(`${ISSUES}/01-triage.md`, issueFile({ title: "01: Triage", status: "needs-triage" }));
    repo.write(`${ISSUES}/02-done.md`, issueFile({ title: "02: Done", status: "awaiting-merge" }));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(result.issues).toEqual([]);
    expect(agent.calls).toHaveLength(0);
    expect(output.join("\n")).toMatch(/no issue is ready/i);
    expect(git(repo.dir, "status", "--porcelain")).toBe("");
    expect(git(repo.dir, "branch", "--list", "issue/*")).toBe("");
  });

  it("exits cleanly when there is no .scratch directory at all", async () => {
    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });
    expect(result.issues).toEqual([]);
  });
});

describe("Next steps at the end of a Run", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const nextSteps = () => output.at(-1)!;

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n");
  });
  afterEach(() => repo.cleanup());

  it("with stacking off, lists the Pull Requests in Issue order without the bottom-up wording, after the usage", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02", status: "ready-for-agent" }));
    repo.commitAll("add issues");
    const config = { ...configWithGate(["true"]), pullRequest: true };

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), publisher: fakePublisher(), config, count: 2, log });

    expect(output.at(-2)).toMatch(/^Usage this Run:/);
    expect(nextSteps().split("\n")).toEqual([
      "Next steps:",
      "- Merge these Pull Requests:",
      "  1. Issue 01: https://github.com/owner/repo/pull/1",
      "  2. Issue 02: https://github.com/owner/repo/pull/2",
      "- Once those Pull Requests are merged, the next Run marks their Issues done; then run `land-done`.",
    ]);
    expect(nextSteps()).not.toContain("land-done` to Land");
  });

  it("without pullRequest, lists the branches to merge in place of Pull Request URLs", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01", status: "ready-for-agent" }));
    repo.commitAll("add issues");

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(nextSteps().split("\n")).toEqual([
      "Next steps:",
      "- Merge these branches into main:",
      "  1. Issue 01: `issue/01-first`",
      "- Once those branches are merged, the next Run marks their Issues done; then run `land-done`.",
    ]);
  });

  it("names a stopped Issue with its status and what to do, and starts with land-done for an Issue the Run marked done", async () => {
    repo.write(`${ISSUES}/01-merged.md`, issueFile({ title: "01", status: "awaiting-merge" }));
    repo.write(`${ISSUES}/02-broken.md`, issueFile({ title: "02", status: "ready-for-agent" }));
    repo.commitAll("add issues");
    git(repo.dir, "checkout", "-q", "-b", "issue/01-merged");
    repo.write("merged.txt", "work\n");
    repo.commitAll("work");
    git(repo.dir, "checkout", "-q", "main");
    git(repo.dir, "merge", "-q", "--no-ff", "-m", "merge", "issue/01-merged");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["false"]), log });

    expect(result.done.map((i) => i.id)).toEqual(["01"]);
    expect(nextSteps().split("\n")).toEqual([
      "Next steps:",
      "- First run `land-done` to Land Issue 01, which this Run marked done.",
      "- Issue 02 is ready-for-human: fix by hand, or edit the Issue and set `ready-for-agent`.",
    ]);
  });

  it("names paused and needs-info Issues with what to do", async () => {
    repo.write(`${ISSUES}/01-unclear.md`, issueFile({ title: "01", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-long.md`, issueFile({ title: "02", status: "ready-for-agent" }));
    repo.commitAll("add issues");
    const unclear = fakeAgent(repo.dir, { review: { review: { specDisagreements: ["The Spec contradicts itself."] } } });
    const limited = fakeAgent(repo.dir, { limit: { stage: "implementer", sessionId: "s-1" } });
    const agent = { run: (call: Parameters<typeof unclear.run>[0]) => (call.branch === "issue/01-unclear" ? unclear : limited).run(call) };

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), count: 2, log });

    expect(nextSteps().split("\n")).toEqual([
      "Next steps:",
      "- Issue 01 is needs-info: fix the Spec or the Issue.",
      "- Issue 02 is paused: run again after the usage window resets.",
    ]);
  });

  it("prints Nothing for a Run to do, then the land-done reminder, when the Run only caught up", async () => {
    repo.write(`${ISSUES}/01-merged.md`, issueFile({ title: "01", status: "awaiting-merge" }));
    repo.write(`${ISSUES}/02-merged.md`, issueFile({ title: "02", status: "awaiting-merge" }));
    repo.commitAll("add issues");
    for (const branch of ["issue/01-merged", "issue/02-merged"]) {
      git(repo.dir, "checkout", "-q", "-b", branch);
      repo.write(`${branch.replace("/", "-")}.txt`, "work\n");
      repo.commitAll("work");
      git(repo.dir, "checkout", "-q", "main");
      git(repo.dir, "merge", "-q", "--no-ff", "-m", "merge", branch);
    }

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(nextSteps().split("\n")).toEqual([
      "Next steps:",
      "- Nothing for a Run to do.",
      "- Run `land-done` to Land Issues 01, 02, which this Run marked done.",
    ]);
    // Landing is left for the human, so no line of the Run may say there is nothing to do.
    expect(output.join("\n")).not.toContain("Nothing to do");
  });

  it("prints only Nothing to do when nothing was caught up", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(nextSteps()).toBe("Next steps:\n- Nothing to do.");
  });
});

describe("Blocked Issues and merge detection", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const blockedBy = (ids: string) => `Blocked by: ${ids}\n\nDo the thing.`;

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n");
  });
  afterEach(() => repo.cleanup());

  it("skips an Issue with an unfinished blocker and picks the next eligible one", async () => {
    repo.write(`${ISSUES}/01-base.md`, issueFile({ title: "01: Base", status: "needs-info" }));
    repo.write(`${ISSUES}/02-done.md`, issueFile({ title: "02: Done", status: "done" }));
    repo.write(`${ISSUES}/03-blocked.md`, issueFile({ title: "03", status: "ready-for-agent", extra: blockedBy("01, 02") }));
    repo.write(`${ISSUES}/04-free.md`, issueFile({ title: "04", status: "ready-for-agent", extra: blockedBy("02") }));
    repo.commitAll("add issues");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(result.issues.map((r) => r.issue.id)).toEqual(["04"]);
    expect(statusOf(repo, "03-blocked.md")).toBe("ready-for-agent");
  });

  it("exits cleanly and lists the blocked Issues when every ready Issue is blocked", async () => {
    repo.write(`${ISSUES}/01-base.md`, issueFile({ title: "01", status: "in-progress" }));
    repo.write(`${ISSUES}/02-waits.md`, issueFile({ title: "02", status: "ready-for-agent", extra: blockedBy("01") }));
    repo.write(`${ISSUES}/03-waits.md`, issueFile({ title: "03", status: "ready-for-agent", extra: blockedBy("01, 02") }));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(result.issues).toEqual([]);
    expect(agent.calls).toHaveLength(0);
    const printed = output.join("\n");
    expect(printed).toMatch(/no issue is ready/i);
    expect(printed).toContain("Issue 02 is blocked by 01");
    expect(printed).toContain("Issue 03 is blocked by 01, 02");
  });

  /** Gives `branch` one commit off main, and merges it into main when `merged`. */
  function branchWithWork(branch: string, merged: boolean): void {
    git(repo.dir, "checkout", "-q", "-b", branch);
    repo.write(`${branch.replace("/", "-")}.txt`, "work\n");
    repo.commitAll(`work on ${branch}`);
    git(repo.dir, "checkout", "-q", "main");
    if (merged) git(repo.dir, "merge", "-q", "--no-ff", "-m", `merge ${branch}`, branch);
  }

  it("moves an awaiting-merge Issue whose branch is merged to done at the start of the Run", async () => {
    repo.write(`${ISSUES}/01-merged.md`, issueFile({ title: "01", status: "awaiting-merge" }));
    repo.commitAll("add issues");
    branchWithWork("issue/01-merged", true);

    const agent = fakeAgent(repo.dir);
    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(statusOf(repo, "01-merged.md")).toBe("done");
    expect(agent.calls).toHaveLength(0);
  });

  it("picks an Issue unblocked by that merge in the same Run", async () => {
    repo.write(`${ISSUES}/01-merged.md`, issueFile({ title: "01", status: "awaiting-merge" }));
    repo.write(`${ISSUES}/02-dependent.md`, issueFile({ title: "02", status: "ready-for-agent", extra: blockedBy("01") }));
    repo.commitAll("add issues");
    branchWithWork("issue/01-merged", true);

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(result.issues.map((r) => r.issue.id)).toEqual(["02"]);
    expect(statusOf(repo, "02-dependent.md")).toBe("awaiting-merge");
  });

  it("leaves an awaiting-merge Issue alone while its branch is unmerged", async () => {
    repo.write(`${ISSUES}/01-pending.md`, issueFile({ title: "01", status: "awaiting-merge" }));
    repo.write(`${ISSUES}/02-dependent.md`, issueFile({ title: "02", status: "ready-for-agent", extra: blockedBy("01") }));
    repo.commitAll("add issues");
    branchWithWork("issue/01-pending", false);

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: configWithGate(["true"]), log });

    expect(result.issues).toEqual([]);
    expect(statusOf(repo, "01-pending.md")).toBe("awaiting-merge");
    expect(statusOf(repo, "02-dependent.md")).toBe("ready-for-agent");
  });
});

describe("Review Session", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n\nSPEC-BODY-MARKER\n");
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
  });
  afterEach(() => repo.cleanup());

  it("runs exactly once, on the Issue's branch, after the Implementer and before the Gate", async () => {
    const agent = fakeAgent(repo.dir, {
      files: { "feature.txt": "IMPLEMENTED-CONTENT-MARKER\n" },
      // The Review Session fixes a Critical Finding; the Gate only passes with the fix.
      review: {
        files: { "fix.txt": "fixed\n" },
        review: { findings: [{ severity: "critical", fixed: true, description: "Off-by-one in loop" }] },
      },
    });

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["test -f fix.txt"]), log });

    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
    const review = agent.calls[1]!;
    expect(review.branch).toBe("issue/01-only");
    // The prompt carries the branch diff and the commits.
    expect(review.prompt).toContain("IMPLEMENTED-CONTENT-MARKER");
    expect(review.prompt).toContain("fake agent: implement issue");

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(git(repo.dir, "log", "--format=%s", "main..issue/01-only").split("\n")).toEqual([
      "fake agent: fix critical finding",
      "fake agent: implement issue",
    ]);
  });

  it("classifies any behaviour other than intended, and any ADR or glossary contradiction, as Critical", async () => {
    repo.write("GLOSSARY.md", "# Glossary\n\nREVIEW-GLOSSARY-MARKER\n");
    repo.commitAll("add glossary");
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    const review = agent.calls.find((c) => c.stage === "review-session")!.prompt;
    // The behaviour test: what a user or caller sees, however small, is Critical.
    expect(review).toMatch(/user or caller/i);
    // Contradicting an ADR or a glossary definition is Critical; an Avoid word in a name is not.
    expect(review).toMatch(/\bADR\b/);
    expect(review).toMatch(/glossary definition/i);
    expect(review).toMatch(/_Avoid_/);
    expect(review).toMatch(/behaves correctly/i);
    // The tiebreak.
    expect(review).toMatch(/might be either/i);
    // The glossary is inlined; the ADRs are named by path.
    expect(review).toContain("REVIEW-GLOSSARY-MARKER");
    expect(review).toContain("`docs/adr/`");
  });

  it("reserves a Spec disagreement for a Spec that is really wrong, and makes smaller doubts Non-critical", async () => {
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    const review = agent.calls.find((c) => c.stage === "review-session")!.prompt;
    // The needs-info threshold: meeting the Issue would break the Spec, or the Spec is impossible or contradicts itself.
    expect(review).toMatch(/meeting the Issue would break the Spec/i);
    expect(review).toMatch(/impossible/i);
    expect(review).toMatch(/contradicts itself/i);
    // Below it: a redundant step, a wording nit or a reasonably filled-in detail is a Non-critical Finding.
    expect(review).toMatch(/redundant step/i);
    expect(review).toMatch(/wording/i);
    expect(review).toMatch(/missing detail/i);
    expect(review).toMatch(/not a Spec disagreement[\s\S]*Non-critical Finding/);
  });

  it("names each configured Gate command in its prompt and says the Run runs the Gate itself", async () => {
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true", "test -f hello.txt"]), log });

    const review = agent.calls.find((c) => c.stage === "review-session")!;
    expect(review.prompt).toContain("```sh\ntrue\ntest -f hello.txt\n```");
    expect(review.prompt).toMatch(/runs the Gate itself after this Review Session/);
  });

  it("appends Non-critical Findings under Comments and prints them with the branch and Gate result", async () => {
    const agent = fakeAgent(repo.dir, {
      review: {
        review: {
          findings: [
            { severity: "non-critical", fixed: false, description: "Rename `tmp` to `pending`" },
            { severity: "critical", fixed: true, description: "Fixed null dereference" },
            { severity: "non-critical", fixed: false, description: "Extract the retry loop" },
          ],
        },
      },
    });

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(text.match(/^## Comments$/gm)).toHaveLength(1);
    expect(comments).toContain("Rename `tmp` to `pending`");
    expect(comments).toContain("Extract the retry loop");
    expect(comments).not.toContain("Fixed null dereference");

    const printed = output.join("\n");
    expect(printed).toContain("issue/01-only");
    expect(printed).toMatch(/gate: passed/i);
    expect(printed).toContain("Rename `tmp` to `pending`");
    expect(printed).toContain("Extract the retry loop");
  });

  it("appends under an existing Comments heading", async () => {
    repo.write(
      `${ISSUES}/01-only.md`,
      issueFile({ title: "01: Only", status: "ready-for-agent", extra: "Body.\n\n## Comments\n\nEarlier human note." }),
    );
    const agent = fakeAgent(repo.dir, {
      review: { review: { findings: [{ severity: "non-critical", fixed: false, description: "Tidy imports" }] } },
    });

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    const text = repo.read(`${ISSUES}/01-only.md`);
    expect(text.match(/^## Comments$/gm)).toHaveLength(1);
    expect(text.indexOf("Tidy imports")).toBeGreaterThan(text.indexOf("Earlier human note."));
  });

  it("prints the Gate result and Findings when the Gate fails too", async () => {
    const agent = fakeAgent(repo.dir, {
      review: { review: { findings: [{ severity: "non-critical", fixed: false, description: "Tidy imports" }] } },
    });

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["false"]), log });

    const printed = output.join("\n");
    expect(printed).toContain("issue/01-only");
    expect(printed).toMatch(/gate: failed/i);
    expect(printed).toContain("Tidy imports");
  });

  it("moves the Issue to needs-info, logs a Spec disagreement and skips the Gate", async () => {
    const agent = fakeAgent(repo.dir, {
      review: {
        review: {
          findings: [{ severity: "non-critical", fixed: false, description: "Tidy imports" }],
          specDisagreements: ["The Spec says retries are unbounded; that can loop forever"],
        },
      },
    });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["spec-disagreement"]);
    expect(existsSync(gateRan)).toBe(false);
    expect(statusOf(repo, "01-only.md")).toBe("needs-info");
    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(comments).toContain("The Spec says retries are unbounded; that can loop forever");
    expect(comments).toContain("Tidy imports");
    const printed = output.join("\n");
    expect(printed).toContain("issue/01-only");
    expect(printed).toContain("The Spec says retries are unbounded; that can loop forever");
  });

  it("sends an Issue with an unfixed Critical Finding to ready-for-human without running the Gate, stopping count N", async () => {
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02: Second", status: "ready-for-agent" }));
    repo.commitAll("add second issue");
    const agent = fakeAgent(repo.dir, {
      review: {
        review: {
          findings: [
            { severity: "critical", fixed: false, description: "Race on shared cache" },
            { severity: "non-critical", fixed: false, description: "Tidy imports" },
          ],
        },
      },
    });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), count: 2, log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["critical-unfixed"]);
    expect(existsSync(gateRan)).toBe(false);
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
    expect(statusOf(repo, "02-second.md")).toBe("ready-for-agent");
    expect(git(repo.dir, "branch", "--list", "issue/02-second")).toBe("");
    const text = repo.read(`${ISSUES}/01-only.md`);
    const comments = text.slice(text.indexOf("## Comments"));
    expect(comments).toContain("Race on shared cache");
    expect(comments).toContain("Tidy imports");
    expect(comments).not.toContain("Gate passed");
    const printed = output.join("\n");
    expect(printed).toContain("issue/01-only");
    expect(printed).toMatch(/gate: not run, because critical findings are unfixed/i);
    expect(printed).toContain("Race on shared cache");
  });

  it("still runs the Gate when every Critical Finding is fixed", async () => {
    const agent = fakeAgent(repo.dir, {
      review: { review: { findings: [{ severity: "critical", fixed: true, description: "Race on shared cache" }] } },
    });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(existsSync(gateRan)).toBe(true);
    expect(statusOf(repo, "01-only.md")).toBe("awaiting-merge");
  });

  it("puts a Spec disagreement before an unfixed Critical Finding: needs-info, and no Gate", async () => {
    const agent = fakeAgent(repo.dir, {
      review: {
        review: {
          findings: [{ severity: "critical", fixed: false, description: "Race on shared cache" }],
          specDisagreements: ["The Spec says retries are unbounded"],
        },
      },
    });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["spec-disagreement"]);
    expect(existsSync(gateRan)).toBe(false);
    expect(statusOf(repo, "01-only.md")).toBe("needs-info");
  });

  it("does not treat a Review Session without Findings as a clean review", async () => {
    const agent = fakeAgent(repo.dir, { review: { noFindings: true } });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["review-failed"]);
    expect(existsSync(gateRan)).toBe(false);
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
    expect(repo.read(`${ISSUES}/01-only.md`)).toMatch(/\*\*Review Session failed\*\*: .*without a valid fenced `json` block of Findings.*The Gate did not run/);
  });

  it("sends an Issue whose Review Session returns no Findings to ready-for-human and goes on to the next Issue", async () => {
    repo.write(`${ISSUES}/02-next.md`, issueFile({ title: "02: Next", status: "ready-for-agent" }));
    repo.commitAll("add second issue");
    const agent = fakeAgent(repo.dir, { review: { noFindings: "issue/01-only" } });
    const gateRuns = join(repo.dir, "gate-runs");
    const publisher = fakePublisher();

    const result = await runWorkflow({
      repoDir: repo.dir,
      agent,
      publisher,
      config: { ...configWithGate([`echo ran >> ${gateRuns}`]), pullRequest: true },
      count: 2,
      log,
    });

    expect(result.issues.map((r) => [r.issue.id, r.outcome])).toEqual([
      ["01", "review-failed"],
      ["02", "awaiting-merge"],
    ]);
    // The Gate ran once: for Issue 02, never on the failed review.
    expect(readFileSync(gateRuns, "utf8")).toBe("ran\n");
    expect(publisher.published.map((p) => p.branch)).toEqual(["issue/02-next"]);
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
    expect(statusOf(repo, "02-next.md")).toBe("awaiting-merge");
    expect(output.join("\n")).toMatch(/Issue 01: the Review Session on issue\/01-only returned no valid Findings/);
  });
});

describe("Usage report", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const usage = {
    implementer: { inputTokens: 1200, outputTokens: 340, cacheCreationTokens: 5000, cacheReadTokens: 80000 },
    "review-session": { inputTokens: 900, outputTokens: 120, cacheCreationTokens: 700, cacheReadTokens: 30000 },
  };

  function usageLine(file: string): string | undefined {
    const text = repo.read(`${ISSUES}/${file}`);
    return text.slice(text.indexOf("## Comments")).split("\n").find((line) => line.includes("Usage"));
  }

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
  });
  afterEach(() => repo.cleanup());

  it("prints each stage's usage and appends a one-line summary to an Issue awaiting merge", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { usage }), config: configWithGate(["true"]), log });

    const expected =
      "Usage: Implementer 1,200 input, 340 output, 5,000 cache creation, 80,000 cache read; " +
      "Review Session 900 input, 120 output, 700 cache creation, 30,000 cache read.";
    expect(usageLine("01-only.md")).toBe(expected);
    expect(output.join("\n")).toContain(`Issue 01: ${expected}`);
  });

  it("shows usage the Agent did not report as unknown and still finishes the Run", async () => {
    const agent = fakeAgent(repo.dir, {
      usage: { implementer: "missing", "review-session": { inputTokens: 900, outputTokens: 120 } },
    });

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    const expected =
      "Usage: Implementer unknown; Review Session 900 input, 120 output, unknown cache creation, unknown cache read.";
    expect(usageLine("01-only.md")).toBe(expected);
    expect(output.join("\n")).toContain(`Issue 01: ${expected}`);
  });

  it("reports usage for an Issue that fails the Gate", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { usage }), config: configWithGate(["false"]), log });

    expect(statusOf(repo, "01-only.md")).toBe("ready-for-human");
    expect(usageLine("01-only.md")).toContain("Implementer 1,200 input");
    expect(output.join("\n")).toContain("Issue 01: Usage: Implementer 1,200 input");
  });

  it("reports usage for an Issue that needs info", async () => {
    const agent = fakeAgent(repo.dir, { usage, review: { review: { specDisagreements: ["The Spec is wrong"] } } });

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(statusOf(repo, "01-only.md")).toBe("needs-info");
    expect(usageLine("01-only.md")).toContain("Review Session 900 input");
    expect(output.join("\n")).toContain("Issue 01: Usage: Implementer 1,200 input");
  });

  it("records usage on the Issue when the Review Session returns no Findings", async () => {
    const agent = fakeAgent(repo.dir, { usage, review: { noFindings: true } });

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(usageLine("01-only.md")).toContain("Implementer 1,200 input");
  });

  it("still prints the usage of finished Issues when a later Issue stops the Run with an error", async () => {
    repo.write(`${ISSUES}/02-next.md`, issueFile({ title: "02: Next", status: "ready-for-agent" }));
    repo.commitAll("add second issue");
    const agent = fakeAgent(repo.dir, {
      usage,
      onCall: (call) => {
        if (call.branch === "issue/02-next") throw new Error("agent crashed");
      },
    });

    await expect(
      runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log, count: 2 }),
    ).rejects.toThrow("agent crashed");

    expect(output.join("\n")).toContain("Issue 01: Usage: Implementer 1,200 input");
  });

  it("prints usage for each Issue of a Run", async () => {
    repo.write(`${ISSUES}/02-next.md`, issueFile({ title: "02: Next", status: "ready-for-agent" }));
    repo.commitAll("add second issue");

    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { usage }), config: configWithGate(["true"]), log, count: 2 });

    const printed = output.join("\n");
    expect(printed).toContain("Issue 01: Usage: Implementer 1,200 input");
    expect(printed).toContain("Issue 02: Usage: Implementer 1,200 input");
    expect(usageLine("02-next.md")).toContain("Implementer 1,200 input");
  });
});

describe("Coding Standards", () => {
  let repo: TempRepo;

  beforeEach(() => {
    repo = createTempRepo();
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
  });
  afterEach(() => repo.cleanup());

  it("gives the Review Session every layer, Project first, and the Implementer none", async () => {
    writeFile(home.dir, PERSONAL_CODING_STANDARDS, "# Mine\n\n- PERSONAL-RULE\n\n## Must\n\n- PERSONAL-MUST\n");
    repo.write(PROJECT_CODING_STANDARDS, "# Ours\n\n## Must\n\n- PROJECT-MUST\n\n## Style\n\n- PROJECT-RULE\n");
    repo.commitAll("add standards");

    const agent = fakeAgent(repo.dir);
    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log: () => {} });

    // The Preset's first line stands in for the Preset layer, so the test is not tied to its wording.
    const presetMarker = (await loadCodingStandards(repo.dir)).at(-1)!.rules.split("\n")[0]!;
    const [implementer, review] = agent.calls.map((c) => c.prompt);
    for (const marker of ["PERSONAL-RULE", "PERSONAL-MUST", "PROJECT-MUST", "PROJECT-RULE", presetMarker]) {
      expect(review).toContain(marker);
      expect(implementer).not.toContain(marker);
    }
    const project = review!.indexOf("PROJECT-RULE");
    const personal = review!.indexOf("PERSONAL-RULE");
    const preset = review!.indexOf(presetMarker);
    expect(project).toBeLessThan(personal);
    expect(personal).toBeLessThan(preset);
  });
});

describe("Pause and resume at the usage limit", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);

  function header(file: string): string {
    return repo.read(`${ISSUES}/${file}`).split(/^## Comments$/m)[0]!;
  }

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "ready-for-agent" }));
    repo.write(`${ISSUES}/02-second.md`, issueFile({ title: "02: Second", status: "ready-for-agent" }));
    repo.commitAll("add issues");
  });
  afterEach(() => repo.cleanup());

  it("pauses at the limit in the Implementer, commits the work in progress, and ends the Run even with count N", async () => {
    const agent = fakeAgent(repo.dir, {
      limit: { stage: "implementer", sessionId: "sess-impl-1", wip: { "half.txt": "half done\n" } },
    });
    const gateRan = join(repo.dir, "gate-ran");

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`]), count: 2, log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["paused"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer"]);
    expect(existsSync(gateRan)).toBe(false);
    expect(statusOf(repo, "01-first.md")).toBe("paused");
    expect(statusOf(repo, "02-second.md")).toBe("ready-for-agent");
    expect(header("01-first.md")).toContain("sess-impl-1");
    expect(header("01-first.md")).toMatch(/Implementer/);
    expect(git(repo.dir, "show", "issue/01-first:half.txt")).toBe("half done");
    expect(git(repo.dir, "worktree", "list")).not.toContain(".sandcastle");
    expect(output.join("\n")).toMatch(/usage limit/i);
  });

  it("resumes a paused Implementer in its original session, then carries on to awaiting-merge", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { limit: { stage: "implementer", sessionId: "sess-impl-1" } }), config: configWithGate([]), log });
    const agent = fakeAgent(repo.dir);

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log });

    expect(result.issues.map((r) => [r.issue.id, r.outcome])).toEqual([["01", "awaiting-merge"]]);
    expect(agent.calls.map((c) => [c.stage, c.resumeSession])).toEqual([
      ["implementer", "sess-impl-1"],
      ["review-session", undefined],
    ]);
    expect(agent.calls[0]!.prompt).toMatch(/resum/i);
    expect(statusOf(repo, "01-first.md")).toBe("awaiting-merge");
    expect(header("01-first.md")).not.toMatch(/Paused/);
  });

  it("resumes a pause in the Review Session in the Review Session, without calling the Implementer again", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { limit: { stage: "review-session", sessionId: "sess-rev-1" } }), config: configWithGate([]), log });
    expect(statusOf(repo, "01-first.md")).toBe("paused");
    expect(header("01-first.md")).toContain("sess-rev-1");
    expect(header("01-first.md")).toMatch(/Review Session/);
    output = [];
    const agent = fakeAgent(repo.dir);

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => [c.stage, c.resumeSession])).toEqual([["review-session", "sess-rev-1"]]);
    const usageLine = output.join("\n").split("Usage this Run:")[1]!;
    expect(usageLine).toMatch(/Review Session/);
    expect(usageLine).not.toMatch(/Implementer/);
  });

  it("resumes a paused Issue before a lower-numbered ready-for-agent Issue", async () => {
    repo.write(
      `${ISSUES}/02-second.md`,
      issueFile({ title: "02: Second", status: "paused\nPaused session: s2\nPaused stage: Implementer" }),
    );
    repo.commitAll("pause second");
    const agent = fakeAgent(repo.dir);

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log });

    expect(result.issues.map((r) => r.issue.id)).toEqual(["02"]);
    expect(agent.calls[0]!.resumeSession).toBe("s2");
  });

  it("says so and starts a fresh Implementer when a paused Issue's pause record is unreadable", async () => {
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "paused" }));
    repo.commitAll("pause without a record");
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log });

    expect(agent.calls.map((c) => [c.stage, c.resumeSession])).toEqual([
      ["implementer", undefined],
      ["review-session", undefined],
    ]);
    expect(output.join("\n")).toMatch(/pause record is unreadable/);
  });

  it("prints the usage of a paused Issue in the Run's usage report", async () => {
    await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir, { limit: { stage: "implementer", sessionId: "s1" } }), config: configWithGate([]), log });

    expect(output.join("\n")).toMatch(/Usage this Run:\nIssue 01: .*Implementer/);
  });

  it("puts the Issue back to ready-for-agent and deletes its empty branch when an Agent call fails", async () => {
    const agent = fakeAgent(repo.dir, { fail: { stage: "implementer" } });

    await expect(runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log })).rejects.toThrow(/sandbox error/);

    expect(statusOf(repo, "01-first.md")).toBe("ready-for-agent");
    expect(git(repo.dir, "branch", "--list", "issue/01-first")).toBe("");
    expect(output.join("\n")).toContain("Issue 01 is back to ready-for-agent: the Implementer failed.");
    expect(output.join("\n")).not.toContain("Could not restore");
  });

  it("commits the work in progress and keeps the branch when a failed Agent call left some", async () => {
    const agent = fakeAgent(repo.dir, { fail: { stage: "implementer", wip: { "half.txt": "half\n" } } });

    await expect(runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log })).rejects.toThrow();

    expect(statusOf(repo, "01-first.md")).toBe("ready-for-agent");
    expect(git(repo.dir, "show", "issue/01-first:half.txt")).toBe("half");
    expect(git(repo.dir, "worktree", "list")).not.toContain(".sandcastle");
  });

  it("pauses the Issue when a failed Agent call left a resumable session", async () => {
    const agent = fakeAgent(repo.dir, { fail: { stage: "review-session", sessionId: "sess-broken" } });

    await expect(runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([]), log })).rejects.toThrow();

    expect(statusOf(repo, "01-first.md")).toBe("paused");
    expect(header("01-first.md")).toContain("sess-broken");
    expect(header("01-first.md")).toMatch(/Review Session/);
  });
});

describe("Finished work isn't re-implemented", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const usage = { implementer: { inputTokens: 100, outputTokens: 50, cacheCreationTokens: 10, cacheReadTokens: 1000 } };

  function withImplementerIterations(implementer: number) {
    const config = configWithGate(["true"]);
    return { ...config, maxIterations: { ...config.maxIterations, implementer } };
  }

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(`${ISSUES}/01-only.md`, issueFile({ title: "01: Only", status: "ready-for-agent" }));
    repo.commitAll("add issue");
  });
  afterEach(() => repo.cleanup());

  it("does not call the Implementer again once it reports completion, though more iterations are allowed", async () => {
    const agent = fakeAgent(repo.dir);

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: withImplementerIterations(3), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
  });

  it("starts a fresh Implementer iteration with the same prompt only while the completion signal is missing, and sums their usage", async () => {
    const agent = fakeAgent(repo.dir, { unfinished: 1, usage });

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: withImplementerIterations(3), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => [c.stage, c.resumeSession])).toEqual([
      ["implementer", undefined],
      ["implementer", undefined],
      ["review-session", undefined],
    ]);
    expect(agent.calls[1]!.prompt).toBe(agent.calls[0]!.prompt);
    expect(output.join("\n")).toContain("Issue 01: Usage: Implementer 200 input, 100 output, 20 cache creation, 2,000 cache read;");
    expect(output.join("\n")).toMatch(/did not print the completion signal; starting iteration 2 of 3/);
  });

  it("stops at maxIterations.implementer when the completion signal never comes", async () => {
    const agent = fakeAgent(repo.dir, { unfinished: 10 });

    await runWorkflow({ repoDir: repo.dir, agent, config: withImplementerIterations(2), log });

    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "implementer", "review-session"]);
    expect(output.join("\n")).toMatch(/did not print the completion signal in 2 iteration\(s\)/);
  });

  it("skips the Implementer and goes straight to the Review Session and Gate when a picked-again Issue's branch already has commits", async () => {
    git(repo.dir, "branch", "issue/01-only");
    git(repo.dir, "checkout", "-q", "issue/01-only");
    repo.write("feature.txt", "implemented\n");
    repo.commitAll("earlier Implementer: implement issue");
    git(repo.dir, "checkout", "-q", "main");
    const gateRan = join(repo.dir, "gate-ran");
    const agent = fakeAgent(repo.dir);

    const result = await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate([`touch ${gateRan}`, "test -f feature.txt"]), log });

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["review-session"]);
    expect(existsSync(gateRan)).toBe(true);
    expect(repo.read(`${ISSUES}/01-only.md`)).toMatch(/Implementer skipped.*1 commit ahead of main/);
    expect(output.join("\n")).toMatch(/Issue 01: .*skips the Implementer/);
    expect(result.issues[0]!.usage).not.toHaveProperty("implementer");
  });

  it("still runs the Implementer when the branch ends in the work in progress of a failed Implementer", async () => {
    const failing = fakeAgent(repo.dir, { fail: { stage: "implementer", wip: { "half.txt": "half\n" } } });
    await expect(runWorkflow({ repoDir: repo.dir, agent: failing, config: configWithGate(["true"]), log })).rejects.toThrow();
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-agent");
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
  });

  it("still runs the Implementer when a failed Implementer had committed all its work without printing the completion signal", async () => {
    const failing = fakeAgent(repo.dir, { fail: { stage: "implementer", committed: { "half.txt": "half\n" } } });
    await expect(runWorkflow({ repoDir: repo.dir, agent: failing, config: configWithGate(["true"]), log })).rejects.toThrow();
    expect(statusOf(repo, "01-only.md")).toBe("ready-for-agent");
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
  });

  it("skips the Implementer when a failed Implementer had printed the completion signal before failing", async () => {
    const failing = fakeAgent(repo.dir, { fail: { stage: "implementer", committed: { "feature.txt": "implemented\n" }, finished: true } });
    await expect(runWorkflow({ repoDir: repo.dir, agent: failing, config: configWithGate(["true"]), log })).rejects.toThrow();
    const agent = fakeAgent(repo.dir);

    await runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), log });

    expect(agent.calls.map((c) => c.stage)).toEqual(["review-session"]);
  });
});

describe("The delete-head-branches warning", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n\nSpec body.\n");
    repo.write(`${ISSUES}/01-first.md`, issueFile({ title: "01: First", status: "ready-for-agent" }));
    repo.commitAll("add issues");
  });
  afterEach(() => repo.cleanup());

  function config(stack: StackMode): Config {
    return { ...configWithGate(["true"]), pullRequest: true, stack };
  }

  /** Runs one Issue, returning the Publisher and how many log lines there were when the Implementer started. */
  async function run(stack: StackMode, setting: DeleteHeadBranches) {
    const publisher = fakePublisher({ deletesHeadBranches: setting });
    const inner = fakeAgent(repo.dir);
    let linesAtFirstCall: number | undefined;
    const agent: Agent = {
      run(call) {
        linesAtFirstCall ??= output.length;
        return inner.run(call);
      },
    };
    const result = await runWorkflow({ repoDir: repo.dir, agent, publisher, config: config(stack), log });
    return { publisher, result, linesAtFirstCall };
  }

  const warnings = () => output.filter((line) => line.includes("Automatically delete head branches"));

  it.each([true, "run"] as const)("with stack %s and the setting off, warns before any Issue is built, then carries on", async (stack) => {
    const { publisher, result, linesAtFirstCall } = await run(stack, "off");

    expect(publisher.deleteHeadBranchesReads).toBe(1);
    expect(warnings()).toHaveLength(1);
    const warning = warnings()[0]!;
    expect(warning).toMatch(/off/);
    expect(warning).toContain("Settings → General → Pull Requests");
    expect(output.indexOf(warning)).toBeLessThan(linesAtFirstCall!);
    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
  });

  it("with stacking on and the setting on, says nothing about it", async () => {
    const { publisher, result } = await run("run", "on");

    expect(publisher.deleteHeadBranchesReads).toBe(1);
    expect(warnings()).toEqual([]);
    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
  });

  it("with stacking on and the setting unknown, logs that it couldn't check, then carries on", async () => {
    const { publisher, result, linesAtFirstCall } = await run(true, "unknown");

    expect(publisher.deleteHeadBranchesReads).toBe(1);
    expect(warnings()).toHaveLength(1);
    const warning = warnings()[0]!;
    expect(warning).toMatch(/couldn't check/);
    expect(warning).toContain("Settings → General → Pull Requests");
    expect(output.indexOf(warning)).toBeLessThan(linesAtFirstCall!);
    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
  });

  it("with stack false, never reads the setting", async () => {
    const { publisher, result } = await run(false, "off");

    expect(publisher.deleteHeadBranchesReads).toBe(0);
    expect(warnings()).toEqual([]);
    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
  });
});
