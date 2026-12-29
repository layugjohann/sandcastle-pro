import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseRunArgs, runWorkflow, type Agent } from "../src/index.js";
import { configWithGate, createTempRepo, fakeAgent, git, issueFile, useTempHome, type TempRepo } from "./helpers.js";

useTempHome();

const ISSUES = ".scratch/feature/issues";
const FILE = `${ISSUES}/01-fix.md`;
const BRANCH = "issue/01-fix";

describe("A Run with --reimplement", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const statusOf = () => /^Status:\s*(\S+)/m.exec(repo.read(FILE))?.[1];
  const subjects = () => git(repo.dir, "log", "--format=%s", `main..${BRANCH}`).split("\n");
  const run = (agent: Agent, extra: { reimplement?: boolean } = { reimplement: true }, gate = ["true"]) =>
    runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(gate), spec: "feature", issue: "01", log, ...extra });

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/feature/spec.md", "# Spec: feature\n");
  });
  afterEach(() => repo.cleanup());

  /** An Issue whose earlier attempt left one commit on its branch, then corrected by the human and set back to ready-for-agent. */
  function correctedIssue(): void {
    repo.write(FILE, issueFile({ title: "01: Fix", status: "ready-for-agent", extra: "Do the thing. HUMAN-CORRECTION" }));
    repo.commitAll("add issue");
    git(repo.dir, "checkout", "-q", "-b", BRANCH);
    repo.write("earlier.txt", "earlier attempt\n");
    repo.commitAll("earlier Implementer: first attempt");
    git(repo.dir, "checkout", "-q", "main");
    repo.write(FILE, `${repo.read(FILE)}\n## Comments\n\n**Gate failed**: EARLIER-RUN-COMMENT\n`);
    repo.commitAll("correct issue");
  }

  it("runs the Implementer on a branch with commits, keeps them, then the Review Session and the Gate", async () => {
    correctedIssue();
    const agent = fakeAgent(repo.dir);

    const result = await run(agent, { reimplement: true }, ["test -f earlier.txt", "test -f feature.txt"]);

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
    expect(subjects()).toContain("earlier Implementer: first attempt");
    expect(subjects()).toContain("fake agent: implement issue");
    expect(result.issues[0]!.usage).toHaveProperty("implementer");
    const text = repo.read(FILE);
    expect(text).toMatch(/\*\*Implementer ran again\*\*: .*1 commit ahead of main/);
    expect(text).not.toContain("Implementer skipped");
    expect(output.join("\n")).toMatch(/Issue 01: .*--reimplement/);
  });

  it("gives the Implementer the Issue as it is now and says the branch has an earlier attempt", async () => {
    correctedIssue();
    const agent = fakeAgent(repo.dir);

    await run(agent);

    const prompt = agent.calls[0]!.prompt;
    expect(prompt).toContain("HUMAN-CORRECTION");
    expect(prompt).toContain("EARLIER-RUN-COMMENT");
    expect(prompt).toContain("already has commits from an earlier attempt");
    expect(prompt).toContain("Change the earlier commits' work where the Issue or those comments ask for it");
  });

  it("catches a branch behind its base up with it before the Implementer starts", async () => {
    correctedIssue();
    repo.write("later-on-main.txt", "later\n");
    repo.commitAll("later work on main");
    const mainTip = git(repo.dir, "rev-parse", "main");
    let caughtUpFirst: boolean | undefined;
    const agent = fakeAgent(repo.dir, {
      onCall: (call) => {
        if (call.stage !== "implementer") return;
        try {
          git(repo.dir, "merge-base", "--is-ancestor", mainTip, BRANCH);
          caughtUpFirst = true;
        } catch {
          caughtUpFirst = false;
        }
      },
    });

    const result = await run(agent);

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(caughtUpFirst).toBe(true);
    expect(repo.read(FILE)).toMatch(/\*\*Merged main into issue\/01-fix\*\*: .*before the Implementer, the Review Session and the Gate\./);
  });

  it("sends the Issue to ready-for-human, without the Implementer, when catching up conflicts", async () => {
    correctedIssue();
    repo.write("earlier.txt", "conflicting change on main\n");
    repo.commitAll("conflicting work on main");
    const branchTip = git(repo.dir, "rev-parse", BRANCH);
    const agent = fakeAgent(repo.dir);

    const result = await run(agent);

    expect(result.issues.map((r) => r.outcome)).toEqual(["base-conflict"]);
    expect(agent.calls).toHaveLength(0);
    expect(statusOf()).toBe("ready-for-human");
    expect(git(repo.dir, "rev-parse", BRANCH)).toBe(branchTip);
    expect(repo.read(FILE)).toContain("did not run the Implementer, the Review Session or the Gate");
    expect(repo.read(FILE)).not.toContain("Implementer ran again");
  });

  it("goes on to the Review Session and the Gate when the Implementer adds no commits", async () => {
    correctedIssue();
    const inner = fakeAgent(repo.dir);
    const calls: string[] = [];
    const agent: Agent = {
      async run(call) {
        calls.push(call.stage);
        if (call.stage === "implementer") return { kind: "completed", usage: { inputTokens: 1, outputTokens: 1 }, finished: true };
        return inner.run(call);
      },
    };
    const before = git(repo.dir, "rev-parse", BRANCH);

    const result = await run(agent);

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(calls).toEqual(["implementer", "review-session"]);
    expect(git(repo.dir, "log", "--format=%H", `main..${BRANCH}`)).toContain(before);
    expect(repo.read(FILE)).toContain("**Gate passed**");
  });

  it("changes nothing on an Issue whose branch has no commits yet", async () => {
    repo.write(FILE, issueFile({ title: "01: Fix", status: "ready-for-agent" }));
    repo.commitAll("add issue");
    const agent = fakeAgent(repo.dir);

    const result = await run(agent);

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["implementer", "review-session"]);
    expect(agent.calls[0]!.prompt).not.toContain("earlier attempt");
    expect(repo.read(FILE)).not.toContain("Implementer ran again");
  });

  it("still skips the Implementer on the named Issue without the option", async () => {
    correctedIssue();
    const agent = fakeAgent(repo.dir);

    const result = await run(agent, {});

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => c.stage)).toEqual(["review-session"]);
    expect(repo.read(FILE)).toContain("**Implementer skipped**");
  });

  it.each([[{ reimplement: true }], [{}]])("resumes a paused Issue in the stage it stopped in (%j)", async (extra) => {
    correctedIssue();
    repo.write(FILE, repo.read(FILE).replace("Status: ready-for-agent", "Status: paused\nPaused session: review-sess\nPaused stage: Review Session"));
    repo.commitAll("pause issue");
    const agent = fakeAgent(repo.dir);

    const result = await run(agent, extra);

    expect(result.issues.map((r) => r.outcome)).toEqual(["awaiting-merge"]);
    expect(agent.calls.map((c) => [c.stage, c.resumeSession])).toEqual([["review-session", "review-sess"]]);
    expect(repo.read(FILE)).not.toContain("Implementer ran again");
  });

  it("refuses reimplement without issue", async () => {
    correctedIssue();
    const agent = fakeAgent(repo.dir);

    await expect(runWorkflow({ repoDir: repo.dir, agent, config: configWithGate(["true"]), spec: "feature", reimplement: true, log })).rejects.toThrow("reimplement needs issue");
    expect(agent.calls).toHaveLength(0);
  });
});

describe("sandcastle-pro run's --reimplement", () => {
  it.each([[["--reimplement"]], [["--spec", "feature", "--reimplement"]], [["--spec", "feature", "--count", "2", "--reimplement"]]])(
    "refuses %j as a usage error",
    (args) => {
      const parsed = parseRunArgs(args);
      expect("error" in parsed && parsed.error).toContain("--reimplement needs --issue");
    },
  );

  it("passes --reimplement with --spec and --issue", () => {
    expect(parseRunArgs(["--spec", "feature", "--issue", "01", "--reimplement"])).toEqual({ spec: "feature", issue: "01", reimplement: true });
  });
});
