import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIssueStore, parseRunArgs, runWorkflow, type Config } from "../src/index.js";
import { configWithGate, createTempRepo, fakeAgent, fakePublisher, git, useTempHome, type TempRepo } from "./helpers.js";

useTempHome();

const ALPHA = ".scratch/alpha/issues";
const BETA = ".scratch/beta/issues";

function issue(spec: "alpha" | "beta", title: string, status: string, extra = "Do the thing."): string {
  return [`# ${title}`, "", `Status: ${status}`, "", `Spec: \`.scratch/${spec}/spec.md\``, "", extra, ""].join("\n");
}

const paused = (session: string) => `paused\nPaused session: ${session}\nPaused stage: Implementer`;

describe("A Run on one named Issue", () => {
  let repo: TempRepo;
  let output: string[];
  const log = (line: string) => output.push(line);
  const printed = () => output.join("\n");
  const statusOf = (path: string) => /^Status:\s*(\S+)/m.exec(repo.read(path))?.[1];
  const config = configWithGate(["true"]);

  beforeEach(() => {
    repo = createTempRepo();
    output = [];
    repo.write(".scratch/alpha/spec.md", "# Spec: alpha\n");
    repo.write(".scratch/beta/spec.md", "# Spec: beta\n");
  });
  afterEach(() => repo.cleanup());

  /** An awaiting-merge Issue of beta with an unmerged branch holding one commit. */
  function awaiting(slug: string, extra = "Do it."): void {
    repo.write(`${BETA}/${slug}.md`, issue("beta", slug, "awaiting-merge", extra));
    repo.commitAll(`add ${slug}`);
    git(repo.dir, "checkout", "-q", "-b", `issue/${slug}`);
    repo.write(`${slug}.txt`, `${slug}\n`);
    repo.commitAll(`${slug}'s work`);
    git(repo.dir, "checkout", "-q", "main");
  }

  it("builds the named Issue though a lower-numbered Issue of the Spec is ready", async () => {
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-two.md`, issue("beta", "02: Beta two", "ready-for-agent"));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "02", log });

    expect(result.issues.map((r) => [r.issue.branch, r.outcome])).toEqual([["issue/02-beta-two", "awaiting-merge"]]);
    expect(result.refused).toBeUndefined();
    expect(new Set(agent.calls.map((c) => c.branch))).toEqual(new Set(["issue/02-beta-two"]));
    expect(statusOf(`${BETA}/01-beta-one.md`)).toBe("ready-for-agent");
  });

  it.each([
    ["7", "07-beta-seven"],
    ["07", "07-beta-seven"],
    ["007", "07-beta-seven"],
    ["12", "12-beta-twelve"],
  ])("takes %s as the number of %s", async (number, slug) => {
    repo.write(`${BETA}/07-beta-seven.md`, issue("beta", "07: Beta seven", "ready-for-agent"));
    repo.write(`${BETA}/12-beta-twelve.md`, issue("beta", "12: Beta twelve", "ready-for-agent"));
    repo.commitAll("add issues");

    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config, spec: "beta", issue: number, log });

    expect(result.issues.map((r) => r.issue.branch)).toEqual([`issue/${slug}`]);
  });

  it("resumes a named Issue that is paused", async () => {
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-paused.md`, issue("beta", "02: Beta paused", paused("beta-session")));
    repo.commitAll("add issues");
    git(repo.dir, "branch", "issue/02-beta-paused");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "2", log });

    expect(result.issues.map((r) => [r.issue.branch, r.outcome])).toEqual([["issue/02-beta-paused", "awaiting-merge"]]);
    expect(agent.calls[0]!.resumeSession).toBe("beta-session");
    expect(statusOf(`${BETA}/01-beta-ready.md`)).toBe("ready-for-agent");
  });

  it("works on the named Issue though another is paused, and mentions the paused one", async () => {
    repo.write(`${BETA}/01-beta-paused.md`, issue("beta", "01: Beta paused", paused("other-session")));
    repo.write(`${BETA}/03-beta-urgent.md`, issue("beta", "03: Beta urgent", "ready-for-agent"));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "03", log });

    expect(result.issues.map((r) => r.issue.branch)).toEqual(["issue/03-beta-urgent"]);
    expect(agent.calls.map((c) => c.resumeSession)).not.toContain("other-session");
    expect(printed()).toContain("Issue 01 is paused too");
    expect(statusOf(`${BETA}/01-beta-paused.md`)).toBe("paused");
  });

  it.each(["in-progress", "awaiting-merge", "needs-triage", "done"])("refuses a named Issue that is %s, naming its status", async (status) => {
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-named.md`, issue("beta", "02: Beta named", status));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "02", publisher: fakePublisher(), log });

    expect(result.issues).toEqual([]);
    expect(result.refused).toContain(`Issue 02 is ${status}`);
    expect(printed()).toContain(`Issue 02 is ${status}`);
    expect(agent.calls).toHaveLength(0);
    expect(statusOf(`${BETA}/01-beta-ready.md`)).toBe("ready-for-agent");
  });

  it("refuses a named Issue with unfinished blockers, naming them, and builds nothing else", async () => {
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    repo.write(`${BETA}/02-beta-blocked.md`, issue("beta", "02: Beta blocked", "ready-for-agent", "Blocked by: 01"));
    repo.commitAll("add issues");

    const agent = fakeAgent(repo.dir);
    const result = await runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "02", log });

    expect(result.issues).toEqual([]);
    expect(result.refused).toContain("Issue 02 is blocked by 01.");
    expect(printed()).toContain("no other Issue instead");
    expect(agent.calls).toHaveLength(0);
    expect(statusOf(`${BETA}/02-beta-blocked.md`)).toBe("ready-for-agent");
  });

  it("refuses a named Issue when the Stack is ambiguous, naming the tops", async () => {
    awaiting("01-beta-one");
    awaiting("02-beta-two");
    repo.write(`${BETA}/03-beta-named.md`, issue("beta", "03: Beta named", "ready-for-agent"));
    repo.commitAll("add issue 03");

    const agent = fakeAgent(repo.dir);
    const stackConfig: Config = { ...config, stack: "run" };
    const result = await runWorkflow({ repoDir: repo.dir, agent, config: stackConfig, publisher: fakePublisher(), spec: "beta", issue: "3", log });

    expect(result.issues).toEqual([]);
    expect(result.refused).toContain("The Stack has 2 tops");
    expect(result.refused).toContain("issue/01-beta-one");
    expect(agent.calls).toHaveLength(0);
  });

  it("still stacks a named Issue on its awaiting-merge blocker", async () => {
    repo.write(`${BETA}/01-beta-ready.md`, issue("beta", "01: Beta ready", "ready-for-agent"));
    awaiting("02-beta-base");
    repo.write(`${BETA}/03-beta-named.md`, issue("beta", "03: Beta named", "ready-for-agent", "Blocked by: 02"));
    repo.commitAll("add issue 03");

    const stackConfig: Config = { ...config, stack: true };
    const result = await runWorkflow({ repoDir: repo.dir, agent: fakeAgent(repo.dir), config: stackConfig, publisher: fakePublisher(), spec: "beta", issue: "03", log });

    expect(result.issues.map((r) => [r.issue.branch, r.outcome])).toEqual([["issue/03-beta-named", "awaiting-merge"]]);
    expect(git(repo.dir, "merge-base", "--is-ancestor", "issue/02-beta-base", "issue/03-beta-named")).toBe("");
    expect(statusOf(`${BETA}/01-beta-ready.md`)).toBe("ready-for-agent");
  });

  it("refuses a number the Spec doesn't have before anything changes, naming the Spec", async () => {
    repo.write(`${ALPHA}/05-alpha-five.md`, issue("alpha", "05: Alpha five", "ready-for-agent"));
    repo.write(`${BETA}/01-beta-merged.md`, issue("beta", "01: Beta merged", "awaiting-merge"));
    repo.commitAll("add issues");
    git(repo.dir, "checkout", "-q", "-b", "issue/01-beta-merged");
    repo.write("merged.txt", "work\n");
    repo.commitAll("work");
    git(repo.dir, "checkout", "-q", "main");
    git(repo.dir, "merge", "-q", "--no-ff", "-m", "merge", "issue/01-beta-merged");

    const agent = fakeAgent(repo.dir);
    const run = runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "05", log });

    await expect(run).rejects.toThrow('Spec "beta" has no Issue 05');
    expect(agent.calls).toHaveLength(0);
    expect(git(repo.dir, "status", "--porcelain")).toBe("");
  });

  it("refuses issue without spec, or together with count", async () => {
    repo.write(`${BETA}/01-beta-one.md`, issue("beta", "01: Beta one", "ready-for-agent"));
    repo.commitAll("add issues");
    const agent = fakeAgent(repo.dir);

    await expect(runWorkflow({ repoDir: repo.dir, agent, config, issue: "01", log })).rejects.toThrow("issue needs spec");
    await expect(runWorkflow({ repoDir: repo.dir, agent, config, spec: "beta", issue: "01", count: 1, log })).rejects.toThrow("can't be combined with count");
    expect(agent.calls).toHaveLength(0);
  });
});

describe("The Issue Store's named Issue", () => {
  let repo: TempRepo;
  beforeEach(() => {
    repo = createTempRepo();
  });
  afterEach(() => repo.cleanup());

  it("finds the Issue by number within its Spec only", async () => {
    repo.write(`${ALPHA}/03-alpha-three.md`, issue("alpha", "03: Alpha three", "ready-for-agent"));
    repo.write(`${BETA}/03-beta-three.md`, issue("beta", "03: Beta three", "ready-for-agent"));
    const store = createIssueStore(repo.dir, { spec: "beta" });

    const named = await store.named(3);
    expect(named.kind === "ready" && named.issue.branch).toBe("issue/03-beta-three");
    expect((await store.named(4)).kind).toBe("missing");
  });
});

describe("sandcastle-pro run's arguments", () => {
  it.each([
    [["--issue", "07"], "--issue needs --spec"],
    [["--spec", "beta", "--issue", "07", "--count", "2"], "--issue can't be combined with --count"],
    [["--spec", "beta", "--count", "1", "--issue", "07"], "--issue can't be combined with --count"],
    [["--spec", "beta", "--issue", "seven"], "--issue must be an Issue number"],
    [["--spec", "beta", "--issue", "0"], "--issue must be an Issue number"],
  ])("refuses %j as a usage error", (args, error) => {
    const parsed = parseRunArgs(args);
    expect("error" in parsed && parsed.error).toContain(error);
  });

  it("passes --spec and --issue, without a count", () => {
    expect(parseRunArgs(["--spec", "beta", "--issue", "07"])).toEqual({ spec: "beta", issue: "07" });
  });

  it("parses the other options as before", () => {
    expect(parseRunArgs([])).toEqual({ count: 1 });
    expect(parseRunArgs(["--spec", "beta", "--count", "3"])).toEqual({ spec: "beta", count: 3 });
    expect(parseRunArgs(["--count", "0"])).toEqual({ error: '--count must be a positive whole number, got "0".' });
  });
});
