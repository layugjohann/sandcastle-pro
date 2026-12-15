import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTempRepo, git, useTempHome, writeFile, type TempRepo } from "./helpers.js";
import { initProject, loadCodingStandards, loadConfig, STATUSES, type DeleteHeadBranches, type Host } from "../src/index.js";

interface FakeHostOptions {
  node?: string;
  /** Path of each command on PATH; `undefined` means not installed. */
  commands?: Record<string, string | undefined>;
  ghLoggedIn?: boolean;
  /** What `claude setup-token` gives: the token, or `undefined` when it fails or is cancelled. */
  token?: string;
  /** Counts each run of `claude setup-token`. */
  setupTokenRuns?: { count: number };
  /** The repo's "Automatically delete head branches" setting. */
  deletesHeadBranches?: DeleteHeadBranches;
  /** Set to make turning that setting on fail with this message. */
  turnOnFails?: string;
}

/** A fake host that also records what init asks GitHub. */
type FakeHost = Host & { reads: string[]; turnedOn: string[] };

/** A machine where every check passes: Node 22, Homebrew's git, gh logged in, and land-done installed. */
function fakeHost({ node = "22.11.0", commands = {}, ghLoggedIn = true, token, setupTokenRuns, deletesHeadBranches = "off", turnOnFails }: FakeHostOptions = {}): FakeHost {
  const paths: Record<string, string | undefined> = {
    git: "/opt/homebrew/bin/git",
    gh: "/opt/homebrew/bin/gh",
    "land-done": "/Users/me/.local/bin/land-done",
    ...commands,
  };
  const reads: string[] = [];
  const turnedOn: string[] = [];
  return {
    nodeVersion: () => node,
    commandPath: async (command) => paths[command],
    ghLoggedIn: async () => ghLoggedIn,
    setupToken: async () => {
      if (setupTokenRuns) setupTokenRuns.count++;
      return token;
    },
    async deletesHeadBranches(repo) {
      reads.push(repo);
      return deletesHeadBranches;
    },
    async turnOnDeleteHeadBranches(repo) {
      if (turnOnFails !== undefined) throw new Error(turnOnFails);
      turnedOn.push(repo);
    },
    reads,
    turnedOn,
  };
}

describe("init", () => {
  useTempHome();
  let dir: string;
  let output: string[];
  const log = (line: string) => output.push(line);
  /** A machine where every check passes, unless a test changes it. */
  let host: FakeHost;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sandcastle-pro-init-"));
    output = [];
    host = fakeHost();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes a project config a Run can load, with the Gate commands from the flags", async () => {
    await initProject({ repoDir: dir, gate: ["npm test", "npm run typecheck"], log, host });

    const config = await loadConfig(dir);
    expect(config.gate).toEqual(["npm test", "npm run typecheck"]);
    expect(config.sandbox).toBe("native");
  });

  it.each([
    ["darwin", undefined, "native", /Seatbelt/],
    ["linux", undefined, "native", /bubblewrap/],
    ["darwin", "docker", "docker", /Docker/],
    ["linux", "docker", "docker", /Docker/],
    ["win32", undefined, "docker", /Docker/],
  ] as const)("on %s with sandbox %s, uses %s and says which sandbox Runs will use", async (platform, sandbox, expected, named) => {
    await initProject({ repoDir: dir, gate: ["true"], sandbox, platform, log, host });

    expect((await loadConfig(dir)).sandbox).toBe(expected);
    expect(output.join("\n")).toMatch(named);
  });

  it("refuses the native sandbox on an OS that has none, and writes nothing", async () => {
    await expect(initProject({ repoDir: dir, gate: ["true"], sandbox: "native", platform: "win32", log, host })).rejects.toThrow(
      /No native sandbox for win32.*--sandbox docker/,
    );
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([[[]], [["npm test", " "]]])("refuses the Gate commands %j and writes nothing, since a Run needs at least one real command", async (gate) => {
    await expect(initProject({ repoDir: dir, gate, log, host })).rejects.toThrow(/at least one Gate command.*--gate/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("writes a Project Coding Standards skeleton that explains `## Must` but adds no rules until the user writes some", async () => {
    await initProject({ repoDir: dir, gate: ["true"], log, host });

    const skeleton = readFileSync(join(dir, ".sandcastle/CODING_STANDARDS.md"), "utf8");
    expect(skeleton).toMatch(/^## Must$/m);
    expect(skeleton).toMatch(/Critical Finding/);
    const project = (await loadCodingStandards(dir)).find((layer) => layer.name === "Project");
    expect(project?.mustRules).toEqual([]);
    expect(project?.rules).not.toMatch(/[-*] /);
  });

  it("writes an env example with the OAuth token and the API key commented out", async () => {
    await initProject({ repoDir: dir, gate: ["true"], log, host });

    const example = readFileSync(join(dir, ".sandcastle/.env.example"), "utf8");
    expect(example).toMatch(/^CLAUDE_CODE_OAUTH_TOKEN=$/m);
    expect(example).toMatch(/^# ANTHROPIC_API_KEY=$/m);
  });

  it("leaves existing files untouched and reports them as skipped, so re-running is safe", async () => {
    const files = [
      "sandcastle-pro.config.json",
      ".sandcastle/CODING_STANDARDS.md",
      ".sandcastle/.env.example",
      "docs/agents/sandcastle-pro-issues.md",
      ".gitignore",
    ];
    const mine = (path: string) => (path === ".gitignore" ? "mine\n.sandcastle/.env\n.sandcastle/logs/\n.sandcastle/worktrees/\n" : `mine: ${path}\n`);
    for (const path of files) writeFile(dir, path, mine(path));

    await initProject({ repoDir: dir, gate: ["npm test"], sandbox: "docker", log, host });

    for (const path of files) {
      expect(readFileSync(join(dir, path), "utf8")).toBe(mine(path));
      expect(output.join("\n")).toMatch(new RegExp(`^skipped +${path.replaceAll(".", "\\.")} `, "m"));
    }
    expect(output.join("\n")).not.toMatch(/^created/m);
    // The flags didn't reach the kept config, so the output must not claim they will be used.
    expect(output.join("\n")).not.toMatch(/Docker|npm test/);
    expect(output.join("\n")).toMatch(/Kept the Gate and sandbox in the existing sandcastle-pro.config.json/);
  });

  it("documents the Issue format, with every status a Run reads or sets, in the project's docs", async () => {
    await initProject({ repoDir: dir, gate: ["true"], log, host });

    const doc = readFileSync(join(dir, "docs/agents/sandcastle-pro-issues.md"), "utf8");
    expect(doc).toContain(".scratch/<feature>/issues/");
    for (const line of ["Status:", "Blocked by:", "Model:", "Spec:", "## Comments"]) expect(doc).toContain(line);
    for (const status of STATUSES) expect(doc).toContain(`\`${status}\``);
  });

  it("tells the user to run `claude setup-token` and where to put the token", async () => {
    await initProject({ repoDir: dir, gate: ["true"], log, host });

    expect(output.join("\n")).toMatch(/claude setup-token[\s\S]*\.sandcastle\/\.env[\s\S]*CLAUDE_CODE_OAUTH_TOKEN/);
  });

  describe("prerequisite checks and Next steps", () => {
    const text = () => output.join("\n");
    /** The numbered "Next steps" items, without their numbers. */
    const nextSteps = () => {
      const start = output.indexOf("Next steps:");
      return start === -1 ? [] : output.slice(start + 1).map((line) => line.replace(/^ {2}\d+\. /, ""));
    };
    /** A project where everything but the checks is already set up. */
    function setUp() {
      writeFile(dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
      writeFile(dir, ".sandcastle/CODING_STANDARDS.md", "# Project Coding Standards\n\n- Use tabs.\n");
      writeFile(dir, ".scratch/login/issues/01-form.md", "# 01: Form\n\nStatus: ready-for-agent\n");
      writeFile(dir, "CLAUDE.md", "Issue format: docs/agents/sandcastle-pro-issues.md\n");
    }

    it("says the checks passed, and lists every setup step that is left, when nothing is set up yet", async () => {
      host = fakeHost({ commands: { "land-done": undefined } });

      await initProject({ repoDir: dir, gate: ["true"], platform: "darwin", host, log });

      expect(text()).toMatch(/Checks passed: Node 22\.11\.0, git at \/opt\/homebrew\/bin\/git/);
      expect(text()).not.toMatch(/✗/);
      const steps = nextSteps();
      expect(steps).toHaveLength(5);
      expect(steps[0]).toMatch(/claude setup-token.*\.sandcastle\/\.env.*CLAUDE_CODE_OAUTH_TOKEN/);
      expect(steps[1]).toMatch(/\.sandcastle\/CODING_STANDARDS\.md/);
      expect(steps[2]).toMatch(/docs\/agents\/sandcastle-pro-issues\.md/);
      expect(steps[3]).toMatch(/first Issues/);
      expect(steps[4]).toMatch(/land-done.*README|land-done.*#optional-helper-land-done/);
      expect(output).toContain("  1. " + steps[0]);
      expect(output).toContain("  5. " + steps[4]);
    });

    it("leaves out of Next steps what is already done", async () => {
      setUp();

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(nextSteps()).toEqual([]);
      expect(text()).toMatch(/Next steps: nothing left/);
    });

    it("leaves out only the steps that are done", async () => {
      writeFile(dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
      writeFile(dir, ".scratch/login/issues/01-form.md", "# 01: Form\n");
      writeFile(dir, "CLAUDE.md", "See docs/agents/sandcastle-pro-issues.md\n");

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(nextSteps()).toEqual([expect.stringMatching(/CODING_STANDARDS/)]);
    });

    it("still lists the token when .sandcastle/.env exists without one", async () => {
      setUp();
      writeFile(dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=\n");

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(nextSteps()).toEqual([expect.stringMatching(/claude setup-token/)]);
    });

    it("reports a Node version below 20 with the fix, writes its files anyway, and lists the fix first", async () => {
      setUp();
      host = fakeHost({ node: "18.19.0" });

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(text()).toMatch(/✗ Node 18\.19\.0 is too old.*20/);
      expect(nextSteps()).toEqual([expect.stringMatching(/Install Node 20 or later.*node --version/)]);
      expect((await loadConfig(dir)).gate).toEqual(["true"]);
    });

    it("reports Apple's /usr/bin/git on macOS with the Seatbelt sandbox, with the fix", async () => {
      setUp();
      host = fakeHost({ commands: { git: "/usr/bin/git" } });

      await initProject({ repoDir: dir, gate: ["true"], platform: "darwin", host, log });

      expect(text()).toMatch(/✗ .*\/usr\/bin\/git/);
      expect(nextSteps()).toEqual([expect.stringMatching(/brew install git.*which git/)]);
      expect(readdirSync(dir)).toContain("sandcastle-pro.config.json");
    });

    it.each([
      ["with Docker", "darwin", "docker"],
      ["on Linux", "linux", "native"],
    ] as const)("does not report /usr/bin/git %s, where Seatbelt doesn't run it", async (_, platform, sandbox) => {
      setUp();
      host = fakeHost({ commands: { git: "/usr/bin/git" } });

      await initProject({ repoDir: dir, gate: ["true"], platform, sandbox, host, log });

      expect(text()).not.toMatch(/\/usr\/bin\/git/);
      expect(nextSteps()).toEqual([]);
    });

    describe("gh, when origin is on GitHub", () => {
      let repo: TempRepo;
      beforeEach(() => {
        repo = createTempRepo();
        git(repo.dir, "remote", "add", "origin", "https://github.com/owner/repo.git");
        writeFile(repo.dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
        writeFile(repo.dir, ".sandcastle/CODING_STANDARDS.md", "- Use tabs.\n");
        writeFile(repo.dir, ".scratch/login/issues/01-form.md", "# 01: Form\n");
        writeFile(repo.dir, "CLAUDE.md", "See docs/agents/sandcastle-pro-issues.md\n");
      });
      afterEach(() => repo.cleanup());

      it("reports a missing gh with the fix: install it, then log in", async () => {
        host = fakeHost({ commands: { gh: undefined } });

        await initProject({ repoDir: repo.dir, gate: ["true"], host, log });

        expect(text()).toMatch(/✗ .*gh .*not installed/);
        expect(nextSteps()).toEqual([expect.stringMatching(/Install gh.*cli\.github\.com.*gh auth login/)]);
        expect((await loadConfig(repo.dir)).gate).toEqual(["true"]);
      });

      it("reports a logged-out gh with the fix: gh auth login", async () => {
        host = fakeHost({ ghLoggedIn: false });

        await initProject({ repoDir: repo.dir, gate: ["true"], host, log });

        expect(text()).toMatch(/✗ .*gh is not logged in/);
        expect(nextSteps()).toEqual(["Run `gh auth login`."]);
      });

      it("says gh is logged in when it is", async () => {
        await initProject({ repoDir: repo.dir, gate: ["true"], host, log });

        expect(text()).toMatch(/Checks passed:.*gh logged in/);
        expect(nextSteps()).toEqual([]);
      });
    });

    it("does not check gh when origin isn't on GitHub", async () => {
      setUp();
      host = fakeHost({ commands: { gh: undefined }, ghLoggedIn: false });

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(text()).not.toMatch(/\bgh\b/);
    });

    it("lists every failed check before the setup steps", async () => {
      host = fakeHost({ node: "18.0.0", commands: { git: "/usr/bin/git", "land-done": undefined } });

      await initProject({ repoDir: dir, gate: ["true"], platform: "darwin", host, log });

      const steps = nextSteps();
      expect(steps).toHaveLength(7);
      expect(steps[0]).toMatch(/Node 20/);
      expect(steps[1]).toMatch(/brew install git/);
      expect(steps[2]).toMatch(/claude setup-token/);
    });

    it("prints the checks and Next steps without asking anything when non-interactive", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { test: "vitest run" } }));
      host = fakeHost({ node: "18.0.0" });

      await initProject({ repoDir: dir, host, log });

      expect(text()).toMatch(/✗ Node 18\.0\.0/);
      expect(nextSteps()[0]).toMatch(/Install Node 20/);
      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run test"]);
    });
  });

  describe("Gate detection", () => {
    it("detects the test, typecheck and lint package scripts, cheapest first, run with npm by default after installing", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { build: "tsc", test: "vitest run", lint: "eslint .", typecheck: "tsc --noEmit" } }));

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run typecheck", "npm run lint", "npm run test"]);
    });

    // The Gate runs in a fresh worktree with no node_modules, so without an install step every script fails
    // with "command not found". A lockfile makes the install exact; without one, a frozen install would fail.
    it.each([
      ["pnpm-lock.yaml", "", {}, "pnpm", "pnpm install --frozen-lockfile"],
      ["yarn.lock", "# yarn lockfile v1\n", {}, "yarn", "yarn install --frozen-lockfile"],
      ["yarn.lock", "__metadata:\n  version: 8\n", {}, "yarn", "yarn install --immutable"],
      ["yarn.lock", "", { packageManager: "yarn@4.5.0" }, "yarn", "yarn install --immutable"],
      ["bun.lock", "", {}, "bun", "bun install --frozen-lockfile"],
      ["bun.lockb", "", {}, "bun", "bun install --frozen-lockfile"],
      ["package-lock.json", "", {}, "npm", "npm ci --no-audit --no-fund"],
      ["npm-shrinkwrap.json", "", {}, "npm", "npm ci --no-audit --no-fund"],
      [undefined, "", { packageManager: "pnpm@9.12.0" }, "pnpm", "pnpm install"],
      ["package-lock.json", "", { packageManager: "yarn@4.5.0" }, "yarn", "yarn install"],
    ] as const)("with lockfile %s holding %j and %j, runs the package scripts with %s after `%s`", async (lockfile, lockText, fields, manager, install) => {
      writeFile(dir, "package.json", JSON.stringify({ ...fields, scripts: { test: "vitest run" } }));
      if (lockfile) writeFile(dir, lockfile, lockText);

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual([install, `${manager} run test`]);
    });

    it("adds no install step when no package script is a Gate command", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { build: "tsc" } }));
      writeFile(dir, "package-lock.json", "");
      writeFile(dir, "Makefile", "test:\n\tgo test ./...\n");

      await initProject({ repoDir: dir, log });

      expect((await loadConfig(dir)).gate).toEqual(["make test"]);
    });

    it("ignores the placeholder test script `npm init` writes, which always fails", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1', lint: "eslint ." } }));

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run lint"]);
    });

    it.each([
      [
        "pyproject.toml with mypy, ruff and pytest settings",
        { "pyproject.toml": '[project]\nname = "app"\n\n[tool.mypy]\nstrict = true\n\n[tool.ruff.lint]\nselect = ["E"]\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n' },
        ["mypy .", "ruff check .", "pytest"],
      ],
      [
        "uv, with pytest as a dev dependency and pyright settings",
        { "pyproject.toml": '[project]\nname = "app"\n\n[dependency-groups]\ndev = ["pytest>=8"]\n\n[tool.pyright]\n', "uv.lock": "" },
        ["uv run pyright", "uv run pytest"],
      ],
      [
        "Poetry",
        { "pyproject.toml": '[tool.poetry]\nname = "app"\n\n[tool.poetry.group.dev.dependencies]\npytest = "^8"\n' },
        ["poetry run pytest"],
      ],
      ["setup.cfg sections", { "setup.cfg": "[metadata]\nname = app\n\n[mypy]\n\n[tool:pytest]\n" }, ["mypy .", "pytest"]],
      ["standalone config files", { "mypy.ini": "[mypy]\n", "ruff.toml": "", "pytest.ini": "[pytest]\n" }, ["mypy .", "ruff check .", "pytest"]],
    ])("detects Python Gate commands from %s", async (_, files, gate) => {
      for (const [path, content] of Object.entries(files)) writeFile(dir, path, content);

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(gate);
    });

    it("ignores Python tools that are only mentioned, or are a prefix of another package's name", async () => {
      writeFile(
        dir,
        "pyproject.toml",
        '[project]\nname = "app"\n# We lint with ruff in CI only.\ndependencies = ["mypy-extensions>=1"]\n\n[dependency-groups]\ndev = ["pytest-cov", "pytest_mock"]\n',
      );
      writeFile(dir, "Makefile", "test:\n\tpython -m unittest\n");

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["make test"]);
    });

    it("fails with a message naming package.json when it is not valid JSON, and writes nothing", async () => {
      writeFile(dir, "package.json", "{ scripts: ");

      await expect(initProject({ repoDir: dir, log, host })).rejects.toThrow(/package\.json/);
      expect(readdirSync(dir)).toEqual(["package.json"]);
    });

    it("detects the test, typecheck and lint Makefile targets, ignoring variables and other targets", async () => {
      writeFile(dir, "Makefile", "TEST := pytest\ntypecheck ::= x\n.PHONY: test lint\n\nbuild:\n\tgo build ./...\n\ntest: build\n\tgo test ./...\n\nlint check:\n\tgolangci-lint run\n");

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["make lint", "make test"]);
    });

    it("combines package scripts and Python tools, adding Makefile targets only for what they don't cover", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { test: "vitest run" } }));
      writeFile(dir, "pyproject.toml", "[tool.ruff]\n");
      // The Makefile's test and lint targets likely wrap the commands above, so only typecheck is added.
      writeFile(dir, "makefile", "typecheck:\n\tmypy .\nlint:\n\truff check .\ntest:\n\tnpm test\n");

      await initProject({ repoDir: dir, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run test", "ruff check .", "make typecheck"]);
    });

    it("fails with a clear message and writes nothing when no Gate commands are detected and no prompt is possible", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { build: "tsc" } }));

      await expect(initProject({ repoDir: dir, log, host })).rejects.toThrow(/No Gate commands detected.*--gate "npm test"/s);
      expect(readdirSync(dir)).toEqual(["package.json"]);
    });

    it("uses the --gate commands instead of the detected ones", async () => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { test: "vitest run" } }));

      await initProject({ repoDir: dir, gate: ["make ci"], log, host });

      expect((await loadConfig(dir)).gate).toEqual(["make ci"]);
    });
  });

  describe("interactive Gate confirmation", () => {
    /** Answers each prompt in turn, recording the questions; fails the test if init asks more than scripted. */
    function scripted(...answers: string[]) {
      const questions: string[] = [];
      const ask = async (question: string) => {
        questions.push(question);
        const answer = answers.shift();
        if (answer === undefined) throw new Error(`Unscripted prompt: ${question}`);
        return answer;
      };
      return { ask, questions, unanswered: answers };
    }

    beforeEach(() => {
      writeFile(dir, "package.json", JSON.stringify({ scripts: { test: "vitest run", lint: "eslint ." } }));
      // So the token isn't offered, leaving only the Gate questions.
      writeFile(dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
    });

    it("shows the detected commands and keeps them all when the user just presses Enter", async () => {
      const user = scripted("", "", "", "");

      await initProject({ repoDir: dir, ask: user.ask, log, host });

      expect(output.join("\n")).toMatch(/Detected Gate commands/);
      expect(user.questions.slice(0, 3)).toEqual([
        expect.stringContaining("npm install"),
        expect.stringContaining("npm run lint"),
        expect.stringContaining("npm run test"),
      ]);
      expect(user.unanswered).toEqual([]);
      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run lint", "npm run test"]);
    });

    it("lets the user drop detected commands and add their own", async () => {
      const user = scripted("", "n", "Y", "  npm run e2e  ", "");

      await initProject({ repoDir: dir, ask: user.ask, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["npm install --no-audit --no-fund", "npm run test", "npm run e2e"]);
    });

    it("asks for commands when none are detected, until the user gives at least one", async () => {
      rmSync(join(dir, "package.json"));
      const user = scripted("", "cargo test", "");

      await initProject({ repoDir: dir, ask: user.ask, log, host });

      expect(output.join("\n")).toMatch(/No Gate commands detected[\s\S]*at least one/);
      expect((await loadConfig(dir)).gate).toEqual(["cargo test"]);
    });

    it("does not ask when --gate is passed", async () => {
      const user = scripted();

      await initProject({ repoDir: dir, gate: ["make ci"], ask: user.ask, log, host });

      expect((await loadConfig(dir)).gate).toEqual(["make ci"]);
    });

    it("does not ask when the config already exists, since the answers could not be applied", async () => {
      writeFile(dir, "sandcastle-pro.config.json", JSON.stringify({ gate: ["make ci"] }));
      const user = scripted();

      await initProject({ repoDir: dir, ask: user.ask, log, host });

      expect(user.questions).toEqual([]);
      expect((await loadConfig(dir)).gate).toEqual(["make ci"]);
    });
  });

  it("git-ignores the env file, logs and worktrees, keeping the existing ignore rules", async () => {
    const repo = createTempRepo();
    try {
      repo.write(".gitignore", "node_modules/\n.sandcastle/.env\n");

      await initProject({ repoDir: repo.dir, gate: ["true"], log, host });

      const ignored = (path: string) => spawnSync("git", ["check-ignore", "-q", path], { cwd: repo.dir }).status === 0;
      expect([".sandcastle/.env", ".sandcastle/logs/run.log", ".sandcastle/worktrees/issue-01/a.ts", "node_modules/x"].filter(ignored)).toHaveLength(4);
      expect([".sandcastle/.env.example", ".sandcastle/CODING_STANDARDS.md", "sandcastle-pro.config.json"].filter(ignored)).toEqual([]);
      const gitignore = repo.read(".gitignore");
      expect(gitignore.startsWith("node_modules/\n.sandcastle/.env\n")).toBe(true);
      expect(gitignore.match(/^\.sandcastle\/\.env$/gm)).toHaveLength(1);
    } finally {
      repo.cleanup();
    }
  });

  describe("offering Pull Requests", () => {
    let repo: TempRepo;
    beforeEach(() => {
      repo = createTempRepo();
    });
    afterEach(() => repo.cleanup());

    const onGitHub = () => git(repo.dir, "remote", "add", "origin", "git@github.com:owner/repo.git");
    /** Answers the Pull Request question with `answer`, and any other question with Enter. */
    function answering(answer: string) {
      const questions: string[] = [];
      const ask = async (question: string) => {
        questions.push(question);
        return /Pull Request/i.test(question) ? answer : "";
      };
      return { ask, questions };
    }
    const asked = (questions: string[]) => questions.some((q) => /Pull Request/i.test(q));

    it("offers to turn Pull Requests on when origin is on GitHub and gh is logged in, and turns them on when the user says yes", async () => {
      onGitHub();
      const user = answering("y");

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host: fakeHost(), log });

      expect(asked(user.questions)).toBe(true);
      const config = await loadConfig(repo.dir);
      expect(config.pullRequest).toBe(true);
      expect(config.bodyWriter).toEqual({ model: "claude-sonnet-5-5", effort: "low" });
      expect(output.join("\n")).toMatch(/Pull Requests: on/);
    });

    it.each([[""], ["n"]])("leaves Pull Requests off when the user answers %j", async (answer) => {
      onGitHub();
      const user = answering(answer);

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host: fakeHost(), log });

      expect(asked(user.questions)).toBe(true);
      expect((await loadConfig(repo.dir)).pullRequest).toBe(false);
    });

    it("does not offer Pull Requests, or mention them, without a GitHub remote", async () => {
      git(repo.dir, "remote", "add", "origin", "https://gitlab.com/owner/repo.git");
      const user = answering("y");
      let checkedGh = false;

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host: { ...fakeHost(), ghLoggedIn: async () => (checkedGh = true) }, log });

      expect(asked(user.questions)).toBe(false);
      expect(checkedGh).toBe(false);
      expect((await loadConfig(repo.dir)).pullRequest).toBe(false);
      expect(readFileSync(join(repo.dir, "sandcastle-pro.config.json"), "utf8")).not.toMatch(/pullRequest|bodyWriter/);
      expect(output.join("\n")).not.toMatch(/Pull Request/i);
    });

    it("does not offer Pull Requests, or mention them, when gh is not logged in", async () => {
      onGitHub();
      const user = answering("y");

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host: fakeHost({ ghLoggedIn: false }), log });

      expect(asked(user.questions)).toBe(false);
      expect((await loadConfig(repo.dir)).pullRequest).toBe(false);
      expect(output.join("\n")).not.toMatch(/Pull Request/i);
    });

    it("does not offer Pull Requests outside a git repo", async () => {
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host: fakeHost(), log });

      expect(asked(user.questions)).toBe(false);
      expect((await loadConfig(dir)).pullRequest).toBe(false);
    });

    it("leaves Pull Requests off without asking when non-interactive, and says how to turn them on", async () => {
      onGitHub();

      await initProject({ repoDir: repo.dir, gate: ["true"], host: fakeHost(), log });

      expect((await loadConfig(repo.dir)).pullRequest).toBe(false);
      expect(output.join("\n")).toMatch(/"pullRequest": true/);
    });

    it("does not offer Pull Requests when the config already exists", async () => {
      onGitHub();
      repo.write("sandcastle-pro.config.json", JSON.stringify({ gate: ["make ci"] }));
      repo.write(".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
      const user = answering("y");

      await initProject({ repoDir: repo.dir, ask: user.ask, host: fakeHost(), log });

      expect(user.questions).toEqual([]);
      expect((await loadConfig(repo.dir)).pullRequest).toBe(false);
    });
  });
  describe("offering stacking and the delete-head-branches setting", () => {
    let repo: TempRepo;
    beforeEach(() => {
      repo = createTempRepo();
      git(repo.dir, "remote", "add", "origin", "git@github.com:owner/repo.git");
      // Already points to the Issue format, so Next steps holds only what these tests are about.
      writeFile(repo.dir, "CLAUDE.md", "Issues: see docs/agents/sandcastle-pro-issues.md\n");
      writeFile(repo.dir, ".sandcastle/.env", "CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x\n");
      writeFile(repo.dir, ".sandcastle/CODING_STANDARDS.md", "- Use tabs.\n");
      writeFile(repo.dir, ".scratch/login/issues/01-form.md", "# 01: Form\n");
    });
    afterEach(() => repo.cleanup());

    const text = () => output.join("\n");
    const nextSteps = () => {
      const start = output.indexOf("Next steps:");
      return start === -1 ? [] : output.slice(start + 1).map((line) => line.replace(/^ {2}\d+\. /, ""));
    };
    /** Answers Pull Requests, stacking and the GitHub setting from `answers`, and anything else with Enter. */
    function answering(answers: { pullRequest?: string; stack?: string; deleteHead?: string }) {
      const questions: string[] = [];
      const ask = async (question: string) => {
        questions.push(question);
        if (/Pull Requests\?/.test(question)) return answers.pullRequest ?? "";
        if (/stacking\?/i.test(question)) return answers.stack ?? "";
        if (/delete head branches/i.test(question)) return answers.deleteHead ?? "";
        return "";
      };
      return { ask, questions };
    }
    const askedStacking = (questions: string[]) => questions.some((q) => /stacking/i.test(q));
    const askedDeleteHead = (questions: string[]) => questions.some((q) => /delete head branches/i.test(q));

    it("offers stacking after Pull Requests are turned on, and writes \"stack\": \"run\" on yes", async () => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: "y" });
      host = fakeHost({ deletesHeadBranches: "on" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      const stackAt = user.questions.findIndex((q) => /stacking/i.test(q));
      const pullRequestAt = user.questions.findIndex((q) => /Pull Requests\?/.test(q));
      expect(stackAt).toBeGreaterThan(pullRequestAt);
      expect(user.questions[stackAt]).toMatch(/\[y\/N\]/);
      const config = await loadConfig(repo.dir);
      expect(config.stack).toBe("run");
      expect(text()).toMatch(/Stacking: on/);
    });

    it.each([[""], ["n"]])("leaves stacking off, and doesn't touch GitHub, when the user answers %j", async (answer) => {
      const user = answering({ pullRequest: "y", stack: answer });
      host = fakeHost();

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(askedStacking(user.questions)).toBe(true);
      expect((await loadConfig(repo.dir)).stack).toBe(false);
      expect(readFileSync(join(repo.dir, "sandcastle-pro.config.json"), "utf8")).not.toMatch(/stack/);
      expect(host.reads).toEqual([]);
      expect(askedDeleteHead(user.questions)).toBe(false);
      expect(nextSteps()).toEqual([]);
    });

    it("does not offer stacking when Pull Requests stay off", async () => {
      const user = answering({ pullRequest: "n", stack: "y" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(askedStacking(user.questions)).toBe(false);
      expect((await loadConfig(repo.dir)).stack).toBe(false);
    });

    it("reads the setting for the origin's repo and asks nothing more when it is already on", async () => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: "y" });
      host = fakeHost({ deletesHeadBranches: "on" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(host.reads).toEqual(["owner/repo"]);
      expect(askedDeleteHead(user.questions)).toBe(false);
      expect(host.turnedOn).toEqual([]);
      expect(nextSteps()).toEqual([]);
    });

    it("asks, naming the repo, and turns the setting on when it is off and the user says yes", async () => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: "y" });
      host = fakeHost({ deletesHeadBranches: "off" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(user.questions).toContainEqual(expect.stringMatching(/Turn on 'Automatically delete head branches' on owner\/repo\? \[y\/N\]/));
      expect(host.turnedOn).toEqual(["owner/repo"]);
      expect(text()).toMatch(/Turned on "Automatically delete head branches" for owner\/repo/);
      expect(nextSteps()).toEqual([]);
      expect((await loadConfig(repo.dir)).stack).toBe("run");
    });

    it.each([[""], ["n"]])("leaves the setting alone and lists it in Next steps when the user answers %j", async (answer) => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: answer });
      host = fakeHost({ deletesHeadBranches: "off" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(askedDeleteHead(user.questions)).toBe(true);
      expect(host.turnedOn).toEqual([]);
      expect(nextSteps()).toEqual([expect.stringMatching(/Automatically delete head branches.*owner\/repo.*Settings → General → Pull Requests/)]);
      expect((await loadConfig(repo.dir)).stack).toBe("run");
    });

    it("prints the manual path and lists it in Next steps when the change fails", async () => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: "y" });
      host = fakeHost({ deletesHeadBranches: "off", turnOnFails: "HTTP 404: Not Found (must have admin rights)" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      const beforeSteps = output.slice(0, output.indexOf("Next steps:")).join("\n");
      expect(beforeSteps).toMatch(/Couldn't turn it on: HTTP 404/);
      expect(beforeSteps).toMatch(/Settings → General → Pull Requests/);
      expect(nextSteps()).toEqual([expect.stringMatching(/Automatically delete head branches.*owner\/repo.*General → Pull Requests/)]);
      expect((await loadConfig(repo.dir)).stack).toBe("run");
    });

    it("lists the setting in Next steps, without asking, when it can't be read", async () => {
      const user = answering({ pullRequest: "y", stack: "y", deleteHead: "y" });
      host = fakeHost({ deletesHeadBranches: "unknown" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(askedDeleteHead(user.questions)).toBe(false);
      expect(host.turnedOn).toEqual([]);
      expect(nextSteps()).toEqual([expect.stringMatching(/Automatically delete head branches.*owner\/repo/)]);
    });

    it("names the repo when origin uses SSH over port 443", async () => {
      git(repo.dir, "remote", "set-url", "origin", "ssh://git@ssh.github.com:443/owner/repo.git");
      const user = answering({ pullRequest: "y", stack: "y" });
      host = fakeHost({ deletesHeadBranches: "on" });

      await initProject({ repoDir: repo.dir, gate: ["true"], ask: user.ask, host, log });

      expect(host.reads).toEqual(["owner/repo"]);
    });

    it("asks nothing and changes nothing on GitHub when non-interactive", async () => {
      host = fakeHost({ deletesHeadBranches: "off" });

      await initProject({ repoDir: repo.dir, gate: ["true"], host, log });

      expect(host.reads).toEqual([]);
      expect(host.turnedOn).toEqual([]);
      const config = await loadConfig(repo.dir);
      expect(config.stack).toBe(false);
      expect(config.pullRequest).toBe(false);
    });
  });
  describe("offering the CLAUDE.md pointer", () => {
    const DOC = "docs/agents/sandcastle-pro-issues.md";
    const MINE = "# My project\n\nIssues: see docs/agents/issue-tracker.md\n";
    const nextSteps = () => {
      const start = output.indexOf("Next steps:");
      return start === -1 ? [] : output.slice(start + 1).map((line) => line.replace(/^ {2}\d+\. /, ""));
    };
    /** Answers the CLAUDE.md question with `answer`, and any other question with Enter. */
    function answering(answer: string) {
      const questions: string[] = [];
      const ask = async (question: string) => {
        questions.push(question);
        return /CLAUDE\.md/.test(question) ? answer : "";
      };
      return { ask, questions };
    }
    const asked = (questions: string[]) => questions.some((q) => /CLAUDE\.md/.test(q));
    const claudeMd = () => readFileSync(join(dir, "CLAUDE.md"), "utf8");

    it("appends one line pointing to the Issue-format doc when the user says yes, changing nothing else", async () => {
      writeFile(dir, "CLAUDE.md", MINE);
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host, log });

      expect(asked(user.questions)).toBe(true);
      const after = claudeMd();
      expect(after.startsWith(MINE)).toBe(true);
      const added = after.slice(MINE.length).trim();
      expect(added.split("\n")).toHaveLength(1);
      expect(added).toContain(DOC);
      expect(output.join("\n")).toMatch(/^updated +CLAUDE\.md/m);
      expect(nextSteps().some((step) => step.includes("CLAUDE.md"))).toBe(false);
    });

    it("keeps the last line of a CLAUDE.md without a trailing newline intact", async () => {
      writeFile(dir, "CLAUDE.md", "# My project");

      await initProject({ repoDir: dir, gate: ["true"], ask: answering("y").ask, host, log });

      expect(claudeMd()).toMatch(/^# My project\n\n[^\n]*docs\/agents\/sandcastle-pro-issues\.md[^\n]*\n$/);
    });

    it.each([[""], ["n"]])("leaves CLAUDE.md alone when the user answers %j, and lists the line in Next steps", async (answer) => {
      writeFile(dir, "CLAUDE.md", MINE);
      const user = answering(answer);

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host, log });

      expect(asked(user.questions)).toBe(true);
      expect(claudeMd()).toBe(MINE);
      expect(nextSteps()).toContainEqual(expect.stringMatching(/CLAUDE\.md.*docs\/agents\/sandcastle-pro-issues\.md/));
    });

    it("asks nothing and lists nothing when CLAUDE.md already points to the doc", async () => {
      const mine = `# My project\n\nRead ${DOC} before writing Issues.\n`;
      writeFile(dir, "CLAUDE.md", mine);
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host, log });

      expect(asked(user.questions)).toBe(false);
      expect(claudeMd()).toBe(mine);
      expect(nextSteps().some((step) => step.includes("CLAUDE.md"))).toBe(false);
    });

    it("asks nothing and creates no CLAUDE.md when there is none, but mentions the doc in Next steps", async () => {
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host, log });

      expect(asked(user.questions)).toBe(false);
      expect(existsSync(join(dir, "CLAUDE.md"))).toBe(false);
      expect(nextSteps()).toContainEqual(expect.stringMatching(/Point your agents.*docs\/agents\/sandcastle-pro-issues\.md/));
    });

    it("asks nothing and appends nothing when non-interactive, and lists the line in Next steps", async () => {
      writeFile(dir, "CLAUDE.md", MINE);

      await initProject({ repoDir: dir, gate: ["true"], host, log });

      expect(claudeMd()).toBe(MINE);
      expect(output.join("\n")).not.toMatch(/\[y\/N\]/);
      expect(nextSteps()).toContainEqual(expect.stringMatching(/CLAUDE\.md.*docs\/agents\/sandcastle-pro-issues\.md/));
    });
  });

  describe("offering to set up the token", () => {
    const ENV = ".sandcastle/.env";
    const TOKEN = "sk-ant-oat01-SECRET_token-value_123";
    let runs: { count: number };
    beforeEach(() => {
      runs = { count: 0 };
    });
    const nextSteps = () => {
      const start = output.indexOf("Next steps:");
      return start === -1 ? [] : output.slice(start + 1).map((line) => line.replace(/^ {2}\d+\. /, ""));
    };
    /** Answers the token question with `answer`, and any other question with Enter. */
    function answering(answer: string) {
      const questions: string[] = [];
      const ask = async (question: string) => {
        questions.push(question);
        return /setup-token/.test(question) ? answer : "";
      };
      return { ask, questions };
    }
    const asked = (questions: string[]) => questions.some((q) => /setup-token/.test(q));
    const env = () => readFileSync(join(dir, ENV), "utf8");

    it("runs `claude setup-token` when the user says yes, and writes the token to .sandcastle/.env", async () => {
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host: fakeHost({ token: TOKEN, setupTokenRuns: runs }), log });

      expect(asked(user.questions)).toBe(true);
      expect(runs.count).toBe(1);
      expect(env()).toBe(`CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}\n`);
      expect(nextSteps().some((step) => /setup-token/.test(step))).toBe(false);
    });

    it.runIf(process.platform !== "win32")("creates .sandcastle/.env readable and writable only by the user", async () => {
      await initProject({ repoDir: dir, gate: ["true"], ask: answering("y").ask, host: fakeHost({ token: TOKEN }), log });

      expect(statSync(join(dir, ENV)).mode & 0o777).toBe(0o600);
    });

    it("never shows the token in its output or in what it asks", async () => {
      const user = answering("y");

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host: fakeHost({ token: TOKEN }), log });

      expect(env()).toContain(TOKEN);
      expect([...output, ...user.questions].join("\n")).not.toContain("SECRET");
    });

    it.each([[""], ["n"]])("runs nothing and writes no .env when the user answers %j, and keeps the token in Next steps", async (answer) => {
      const user = answering(answer);

      await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host: fakeHost({ token: TOKEN, setupTokenRuns: runs }), log });

      expect(asked(user.questions)).toBe(true);
      expect(runs.count).toBe(0);
      expect(existsSync(join(dir, ENV))).toBe(false);
      expect(nextSteps()[0]).toMatch(/claude setup-token.*\.sandcastle\/\.env/);
    });

    it("writes no .env when `claude setup-token` fails or is cancelled, and keeps the token in Next steps", async () => {
      await initProject({ repoDir: dir, gate: ["true"], ask: answering("y").ask, host: fakeHost({ setupTokenRuns: runs }), log });

      expect(runs.count).toBe(1);
      expect(existsSync(join(dir, ENV))).toBe(false);
      expect(output.join("\n")).toMatch(/setup-token.*not written/);
      expect(nextSteps()[0]).toMatch(/claude setup-token.*\.sandcastle\/\.env/);
    });

    it.each([["with a token", `CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}\n`], ["without one", "# mine\n"]])(
      "asks nothing, runs nothing and leaves .sandcastle/.env alone when it already exists %s",
      async (_, content) => {
        writeFile(dir, ENV, content);
        const user = answering("y");

        await initProject({ repoDir: dir, gate: ["true"], ask: user.ask, host: fakeHost({ token: "sk-ant-oat01-other", setupTokenRuns: runs }), log });

        expect(asked(user.questions)).toBe(false);
        expect(runs.count).toBe(0);
        expect(env()).toBe(content);
        expect(output.join("\n")).not.toContain("SECRET");
      },
    );

    it("asks nothing and runs nothing when non-interactive, and keeps the token in Next steps", async () => {
      await initProject({ repoDir: dir, gate: ["true"], host: fakeHost({ token: TOKEN, setupTokenRuns: runs }), log });

      expect(runs.count).toBe(0);
      expect(existsSync(join(dir, ENV))).toBe(false);
      expect(output.join("\n")).not.toMatch(/\[y\/N\]/);
      expect(nextSteps()[0]).toMatch(/claude setup-token/);
    });
  });
});
