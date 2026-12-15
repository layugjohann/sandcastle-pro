import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, chmod, mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { API_KEY, ENV_FILE, OAUTH_TOKEN, resolveAuth } from "./auth.js";
import { loadCodingStandards, PROJECT_CODING_STANDARDS } from "./coding-standards.js";
import { CONFIG_FILE, DEFAULT_CONFIG, isGate, type SandboxChoice } from "./config.js";
import { readOptional } from "./files.js";
import { detectGate } from "./gate-detection.js";
import { systemHost, type Host } from "./host.js";

export interface InitOptions {
  repoDir: string;
  /** Gate commands, in the order they run. Detected from the project when omitted. */
  gate?: string[];
  /** Defaults to the native sandbox for the OS, or Docker where the OS has none. */
  sandbox?: SandboxChoice;
  /** The OS Runs will use; defaults to this one. */
  platform?: NodeJS.Platform;
  /**
   * Asks the user a question and resolves to their answer. When given, the detected Gate commands are
   * confirmed or edited interactively; when omitted, they are used as detected.
   */
  ask?: (question: string) => Promise<string>;
  /** The machine `init` checks (Node version, `git` and `gh`) and runs `claude setup-token` on. Defaults to the real one. */
  host?: Host;
  log?: (line: string) => void;
}

const exec = promisify(execFile);

/** The native sandbox Sandcastle provides for each OS that has one. */
const NATIVE_SANDBOXES: Partial<Record<NodeJS.Platform, string>> = { darwin: "Seatbelt", linux: "bubblewrap" };

/** Makes a project ready for Runs. Never overwrites an existing file; may append to one with the user's OK. */
export async function initProject({
  repoDir,
  gate,
  sandbox,
  platform = process.platform,
  ask,
  host = systemHost,
  log = console.log,
}: InitOptions): Promise<void> {
  const native = NATIVE_SANDBOXES[platform];
  sandbox ??= native ? "native" : "docker";
  if (gate !== undefined && !isGate(gate)) {
    throw new Error(`Pass at least one Gate command, and no blank ones, e.g. --gate "npm test". Got ${JSON.stringify(gate)}.`);
  }
  if (sandbox === "native" && !native) throw new Error(`No native sandbox for ${platform}. Use --sandbox docker.`);

  const gitHubRepo = await originGitHubRepo(repoDir);
  const onGitHub = gitHubRepo !== undefined;
  const checks = await checkPrerequisites(host, { platform, sandbox, onGitHub });
  reportChecks(checks, log);

  // An existing config is kept, so there is nothing to detect or ask.
  const configExists = existsSync(join(repoDir, CONFIG_FILE));
  let pullRequest = false;
  let stack = false;
  /** The step left for the delete-head-branches setting, when it isn't known to be on. */
  let gitHubStep: string | undefined;
  if (!configExists) {
    gate ??= await chooseGate(await detectGate(repoDir), ask, log);
    // Offered only where publishing can work; elsewhere the setting stays off without a word.
    if (onGitHub && checks.ghLoggedIn) pullRequest = await choosePullRequest(ask, log);
    if (pullRequest && ask) {
      stack = await chooseStack(ask, log);
      if (stack) gitHubStep = await offerDeleteHeadBranches(gitHubRepo!, host, ask, log);
    }
    const config = {
      gate,
      model: DEFAULT_CONFIG.model,
      effort: DEFAULT_CONFIG.effort,
      sandbox,
      ...(pullRequest ? { pullRequest, bodyWriter: DEFAULT_CONFIG.bodyWriter } : {}),
      ...(stack ? { stack: "run" } : {}),
    };
    await writeNew(repoDir, CONFIG_FILE, `${JSON.stringify(config, null, 2)}\n`, log);
  } else {
    log(`skipped  ${CONFIG_FILE} (already exists)`);
  }
  await writeNew(repoDir, PROJECT_CODING_STANDARDS, PROJECT_CODING_STANDARDS_SKELETON, log);
  await writeNew(repoDir, ENV_EXAMPLE_FILE, ENV_EXAMPLE, log);
  await writeNew(repoDir, ISSUE_FORMAT_DOC, ISSUE_FORMAT, log);
  await addGitIgnoreEntries(repoDir, log);
  await offerTokenSetup(repoDir, ask, host, log);
  const pointer = await offerClaudeMdPointer(repoDir, ask, log);

  log("");
  if (gate !== undefined && !configExists) {
    log(`Sandbox: ${sandbox === "native" ? `${native} (native to ${platform})` : "Docker"}`);
    log(`Gate:    ${gate.join(" && ")}`);
    if (pullRequest) {
      const { model, effort } = DEFAULT_CONFIG.bodyWriter;
      log(`Pull Requests: on; each Issue that passes the Gate is published, its body written by ${model} at ${effort} effort.`);
    }
    if (stack) log('Stacking: on ("stack": "run"); each Issue is built on the one before it. Merge their Pull Requests bottom-up.');
  } else {
    log(`Kept the Gate and sandbox in the existing ${CONFIG_FILE}; edit it to change them.`);
  }
  log("");
  const steps = [
    ...checks.failed.map((check) => check.fix),
    ...(gitHubStep === undefined ? [] : [gitHubStep]),
    ...(await setupLeft(repoDir, host, pointer)),
  ];
  if (steps.length === 0) {
    log("Next steps: nothing left to set up. Run `npx sandcastle-pro run`.");
    return;
  }
  log("Next steps:");
  steps.forEach((step, i) => log(`  ${i + 1}. ${step}`));
}

/** A prerequisite the machine lacks: what is wrong, and how to fix it. */
interface FailedCheck {
  problem: string;
  fix: string;
}

interface Checks {
  failed: FailedCheck[];
  /** What passed, to name when nothing failed. */
  passed: string[];
  /** Whether `gh` is installed and logged in; false when `origin` isn't on GitHub, since it isn't checked then. */
  ghLoggedIn: boolean;
}

const MIN_NODE_MAJOR = 20;

/** Checks the machine for what Runs need. Never throws: each failure is returned with its fix. */
async function checkPrerequisites(
  host: Host,
  { platform, sandbox, onGitHub }: { platform: NodeJS.Platform; sandbox: SandboxChoice; onGitHub: boolean },
): Promise<Checks> {
  const checks: Checks = { failed: [], passed: [], ghLoggedIn: false };

  const node = host.nodeVersion().replace(/^v/, "");
  if (Number.parseInt(node, 10) >= MIN_NODE_MAJOR) checks.passed.push(`Node ${node}`);
  else {
    checks.failed.push({
      problem: `Node ${node} is too old: Runs need Node ${MIN_NODE_MAJOR} or later.`,
      fix: `Install Node ${MIN_NODE_MAJOR} or later (from https://nodejs.org or your version manager), then check with \`node --version\`.`,
    });
  }

  // Only Seatbelt blocks Apple's git, whose xcrun shim it can't run.
  if (platform === "darwin" && sandbox === "native") {
    const git = await host.commandPath("git");
    if (git === "/usr/bin/git") {
      checks.failed.push({
        problem: "git on your PATH is Apple's /usr/bin/git, which the Seatbelt sandbox blocks.",
        fix: "Run `brew install git`, then check with `which git` that it no longer prints /usr/bin/git.",
      });
    } else if (git !== undefined) checks.passed.push(`git at ${git}`);
  }

  if (onGitHub) {
    if ((await host.commandPath("gh")) === undefined) {
      checks.failed.push({
        problem: "origin is on GitHub, but gh (the GitHub CLI) is not installed.",
        fix: "Install gh from https://cli.github.com/, then run `gh auth login`.",
      });
    } else if (!(await host.ghLoggedIn())) {
      checks.failed.push({ problem: "origin is on GitHub, but gh is not logged in.", fix: "Run `gh auth login`." });
    } else {
      checks.ghLoggedIn = true;
      checks.passed.push("gh logged in");
    }
  }
  return checks;
}

function reportChecks({ failed, passed }: Checks, log: (line: string) => void): void {
  if (failed.length === 0) {
    log(`Checks passed: ${passed.join(", ")}.`);
  } else {
    log("Checks:");
    for (const { problem, fix } of failed) {
      log(`  ✗ ${problem}`);
      log(`    Fix: ${fix}`);
    }
    log("init still writes its files; fix these afterwards, no need to run init again.");
  }
  log("");
}

const LAND_DONE_DOCS = "https://github.com/layugjohann/sandcastle-pro#optional-helper-land-done";

/** The setup steps the user still has to do in this project, in the order to do them. */
async function setupLeft(repoDir: string, host: Host, pointer: PointerState): Promise<string[]> {
  const steps: string[] = [];
  if (!hasCredential(repoDir)) {
    steps.push(
      `Run \`claude setup-token\` and put the token in ${ENV_FILE} as ${OAUTH_TOKEN}=... ` +
        `(see ${ENV_EXAMPLE_FILE}; set ${API_KEY} there instead to bill the API).`,
    );
  }
  const project = (await loadCodingStandards(repoDir)).find((layer) => layer.name === "Project");
  const hasRules = project !== undefined && (project.mustRules.length > 0 || project.rules.split("\n").some((line) => /^\s*[^#\s]/.test(line)));
  if (!hasRules) {
    steps.push(`Add rules for this codebase to ${PROJECT_CODING_STANDARDS}.`);
  }
  if (pointer === "missing") {
    steps.push(`Add this line to ${CLAUDE_MD}, so agents read the Issue format Runs use: ${CLAUDE_MD_POINTER}`);
  } else if (pointer === "no-file") {
    steps.push(
      `Point your agents' instructions (e.g. a ${CLAUDE_MD}) at ${ISSUE_FORMAT_DOC}, so they read the Issue format Runs use.`,
    );
  }
  if (!(await hasIssues(repoDir))) {
    steps.push(`Write your first Issues under .scratch/<feature>/issues/ (format: ${ISSUE_FORMAT_DOC}), then run \`npx sandcastle-pro run\`.`);
  }
  if ((await host.commandPath("land-done")) === undefined) {
    steps.push(`Install \`land-done\` on your PATH, to Land done Issues with one command: ${LAND_DONE_DOCS}`);
  }
  return steps;
}

/** Whether the env file holds a token or API key. Only the file counts, since that is where Runs look first. */
function hasCredential(repoDir: string): boolean {
  try {
    resolveAuth(repoDir, {});
    return true;
  } catch {
    return false;
  }
}

/** Whether any `.scratch/<feature>/issues/*.md` file exists. */
async function hasIssues(repoDir: string): Promise<boolean> {
  const scratch = join(repoDir, ".scratch");
  if (!existsSync(scratch)) return false;
  for (const feature of await readdir(scratch, { withFileTypes: true })) {
    if (!feature.isDirectory()) continue;
    const issues = join(scratch, feature.name, "issues");
    if (existsSync(issues) && (await readdir(issues)).some((name) => name.endsWith(".md"))) return true;
  }
  return false;
}

/**
 * The Gate commands to write. Without `ask`, the detected ones, or an error when there are none. With
 * `ask`, the user keeps or drops each detected command and adds their own, ending up with at least one.
 */
async function chooseGate(detected: string[], ask: InitOptions["ask"], log: (line: string) => void): Promise<string[]> {
  if (!ask) {
    if (detected.length > 0) return detected;
    throw new Error(
      "No Gate commands detected: no test, typecheck or lint package scripts, Python tools or Makefile targets. " +
        'Pass them with --gate, e.g. --gate "npm test".',
    );
  }
  const gate: string[] = [];
  if (detected.length > 0) {
    log("Detected Gate commands. A Run's change must pass each, in this order:");
    for (const command of detected) {
      if (!/^\s*n/i.test(await ask(`  Keep \`${command}\`? [Y/n] `))) gate.push(command);
    }
  } else {
    log("No Gate commands detected. A Run's change must pass each Gate command, in order.");
  }
  log("Add Gate commands, one per line. Leave the line blank to finish.");
  for (;;) {
    const command = (await ask("  > ")).trim();
    if (command !== "") gate.push(command);
    else if (gate.length > 0) return gate;
    else log("The Gate needs at least one command.");
  }
}

/**
 * The GitHub repo `origin` points at, as `owner/name`, or `undefined` when `origin` isn't on GitHub, is missing,
 * or this isn't a git repo. `git push` uses `origin`. SSH over port 443 (`ssh.github.com:443`) counts as GitHub too.
 */
async function originGitHubRepo(repoDir: string): Promise<string | undefined> {
  try {
    const origin = (await exec("git", ["remote", "get-url", "origin"], { cwd: repoDir })).stdout.trim();
    const match = /github\.com(?::\d+)?[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(origin);
    return match ? `${match[1]}/${match[2]}` : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether to turn `pullRequest` on. With `ask`, the user's answer, off unless they say yes. Without it,
 * off, with a pointer to the setting, since a non-interactive init should not publish anything on its own.
 */
async function choosePullRequest(ask: InitOptions["ask"], log: (line: string) => void): Promise<boolean> {
  if (!ask) {
    log(`This repo is on GitHub and gh is logged in: set "pullRequest": true in ${CONFIG_FILE} to publish each Issue as a Pull Request.`);
    return false;
  }
  log("This repo is on GitHub and gh is logged in, so Runs can publish each Issue that passes the Gate as a Pull Request.");
  return /^\s*y/i.test(await ask("  Turn on Pull Requests? [y/N] "));
}

/**
 * Offers to run `claude setup-token` and write its token to {@link ENV_FILE}, only when that file doesn't
 * exist. Defaults to no; without `ask`, nothing is asked or run. The token is never logged, and an existing
 * env file is never touched. When the command fails or is cancelled, no file is written.
 */
async function offerTokenSetup(repoDir: string, ask: InitOptions["ask"], host: Host, log: (line: string) => void): Promise<void> {
  const path = join(repoDir, ENV_FILE);
  if (!ask || existsSync(path)) return;
  // Not "no credentials": a Run also takes them from the environment, which this offer doesn't look at.
  log(`${ENV_FILE} doesn't exist yet, so it holds no Claude token for Runs.`);
  if (!/^\s*y/i.test(await ask(`  Run \`claude setup-token\` now and save the token to ${ENV_FILE}? [y/N] `))) return;
  const token = await host.setupToken();
  if (token === undefined || !/^[^\s=#"']+$/.test(token)) {
    log(`\`claude setup-token\` didn't give a token, so ${ENV_FILE} was not written.`);
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  // `wx` refuses to replace a file created in the meantime; the mode keeps the token from other users.
  await writeFile(path, `${OAUTH_TOKEN}=${token}\n`, { flag: "wx", mode: 0o600 });
  // The mode given on creation is reduced by the umask, so it is set again.
  await chmod(path, 0o600);
  log(`created  ${ENV_FILE} (with ${OAUTH_TOKEN}, readable only by you)`);
}

/** Whether to turn on stacking (`"stack": "run"`): off unless the user says yes. Asked only once Pull Requests are on. */
async function chooseStack(ask: (question: string) => Promise<string>, log: (line: string) => void): Promise<boolean> {
  log(
    'Stacking ("stack": "run") builds each Issue on the one before it, so a Run can do several Issues while their ' +
      "Pull Requests wait for you. You then merge them bottom-up, with merge commits.",
  );
  return /^\s*y/i.test(await ask("  Turn on stacking? [y/N] "));
}

/** Where to turn on the delete-head-branches setting by hand. */
function deleteHeadBranchesManually(repo: string): string {
  return (
    `Turn on "Automatically delete head branches" on ${repo} in Settings → General → Pull Requests ` +
    `(https://github.com/${repo}/settings; needs a repo admin). Stacking needs it so GitHub retargets the next Pull Request when you merge one.`
  );
}

/**
 * Stacking needs GitHub to delete a merged Pull Request's branch, so the next one is retargeted. Reads the
 * setting and, when it is off, offers to turn it on. Returns the step left for the user, or `undefined` when the
 * setting is on.
 */
async function offerDeleteHeadBranches(
  repo: string,
  host: Host,
  ask: (question: string) => Promise<string>,
  log: (line: string) => void,
): Promise<string | undefined> {
  const setting = await host.deletesHeadBranches(repo);
  if (setting === "on") {
    log(`"Automatically delete head branches" is on for ${repo}, as stacking needs.`);
    return undefined;
  }
  if (setting === "unknown") {
    log(`Couldn't read whether "Automatically delete head branches" is on for ${repo}; stacking needs it.`);
    return deleteHeadBranchesManually(repo);
  }
  log(`Stacking needs "Automatically delete head branches", which is off for ${repo}.`);
  if (!/^\s*y/i.test(await ask(`  Turn on 'Automatically delete head branches' on ${repo}? [y/N] `))) {
    return deleteHeadBranchesManually(repo);
  }
  try {
    await host.turnOnDeleteHeadBranches(repo);
    log(`Turned on "Automatically delete head branches" for ${repo}.`);
    return undefined;
  } catch (error) {
    log(`Couldn't turn it on: ${(error as Error).message}`);
    log(`  ${deleteHeadBranchesManually(repo)}`);
    return deleteHeadBranchesManually(repo);
  }
}

const ISSUE_FORMAT_DOC = "docs/agents/sandcastle-pro-issues.md";
const CLAUDE_MD = "CLAUDE.md";

/** The line appended to `CLAUDE.md`. It names {@link ISSUE_FORMAT_DOC}, which is how its presence is detected. */
const CLAUDE_MD_POINTER = `Issues for sandcastle-pro Runs: read \`${ISSUE_FORMAT_DOC}\` for their format and statuses.`;

/** Whether `CLAUDE.md` points to the Issue-format doc once the offer is over. */
type PointerState = "present" | "missing" | "no-file";

/**
 * Offers to append {@link CLAUDE_MD_POINTER} to `CLAUDE.md` when it exists and doesn't mention the
 * Issue-format doc yet. Defaults to no; without `ask`, nothing is asked or appended. Only ever appends.
 */
async function offerClaudeMdPointer(repoDir: string, ask: InitOptions["ask"], log: (line: string) => void): Promise<PointerState> {
  const path = join(repoDir, CLAUDE_MD);
  const existing = await readOptional(path);
  if (existing === undefined) return "no-file";
  if (existing.includes(ISSUE_FORMAT_DOC)) return "present";
  if (!ask) return "missing";
  log(`${CLAUDE_MD} doesn't point to ${ISSUE_FORMAT_DOC}, so agents may read another Issue format.`);
  if (!/^\s*y/i.test(await ask(`  Append a line to ${CLAUDE_MD} that points to it? [y/N] `))) return "missing";
  const separator = existing === "" ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  await appendFile(path, `${separator}${CLAUDE_MD_POINTER}\n`);
  log(`updated  ${CLAUDE_MD} (points to ${ISSUE_FORMAT_DOC})`);
  return "present";
}

/** Appends the entries `.gitignore` lacks, creating it if needed. Existing lines are never changed. */
async function addGitIgnoreEntries(repoDir: string, log: (line: string) => void): Promise<void> {
  const path = join(repoDir, ".gitignore");
  const existing = await readOptional(path);
  const present = new Set((existing ?? "").split(/\r?\n/).map((line) => line.trim()));
  const missing = GIT_IGNORE_ENTRIES.filter((entry) => !present.has(entry));
  if (missing.length === 0) {
    log("skipped  .gitignore (already ignores the env file, logs and worktrees)");
    return;
  }
  const separator = existing === undefined || existing === "" ? "" : existing.endsWith("\n") ? "\n" : "\n\n";
  await appendFile(path, `${separator}# sandcastle-pro\n${missing.join("\n")}\n`);
  log(`${existing === undefined ? "created " : "updated "} .gitignore (${missing.join(", ")})`);
}

/** Writes a file that doesn't exist yet, or leaves an existing one untouched. */
async function writeNew(repoDir: string, path: string, content: string, log: (line: string) => void): Promise<void> {
  const full = join(repoDir, path);
  if (existsSync(full)) {
    log(`skipped  ${path} (already exists)`);
    return;
  }
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, content);
  log(`created  ${path}`);
}

const ENV_EXAMPLE_FILE = ".sandcastle/.env.example";

/** Kept out of git: the real env file with the token, and Sandcastle's logs and worktrees. */
const GIT_IGNORE_ENTRIES = [ENV_FILE, ".sandcastle/logs/", ".sandcastle/worktrees/"];

const ENV_EXAMPLE = `# Copy this file to ${ENV_FILE} and fill in one credential. ${ENV_FILE} is git-ignored.

# Bills your Claude subscription (Pro or Max). Create it with: claude setup-token
${OAUTH_TOKEN}=

# Or bill the API instead. Used only when ${OAUTH_TOKEN} is empty.
# ${API_KEY}=
`;


const ISSUE_FORMAT = `# Issue format for sandcastle-pro

Runs read Issues from local markdown files. Plan Specs and Issues in a normal Claude Code session;
a Run only implements and reviews them.

## Files

- One feature per directory: \`.scratch/<feature>/\`.
- The Spec is \`.scratch/<feature>/spec.md\`.
- One Issue per file: \`.scratch/<feature>/issues/NN-slug.md\`, numbered from \`01\`.
  The Run works on the Issue's own branch, \`issue/NN-slug\`.

## Lines near the top

- \`Status:\` the Issue's status (below). Required: an Issue without a known status is never picked.
- \`Blocked by:\` numbers of Issues in the same \`issues/\` directory that must be \`done\` first, e.g. \`Blocked by: 02, 05\`. Missing or \`None\` means unblocked.
  With \`"stack": true\` in the config (which needs \`"pullRequest": true\`), an Issue whose only blocker that is not
  \`done\` is \`awaiting-merge\` starts as a Stacked Issue: its branch is cut from that blocker's branch, its Review Session
  only sees its own commits, and its Pull Request targets that branch. Merge the chain in order, with merge commits.
  With \`"stack": "run"\`, every Issue starts as a Stacked Issue on the top of the Stack, whether or not that Issue is
  one of its blockers; an \`awaiting-merge\` blocker must be in the Stack below the top. Merge the Stack from the bottom up.
- \`Stacked on:\` the branch of the Base Issue a Stacked Issue is built on, e.g. \`Stacked on: issue/01-first\`. Set by a Run; leave it
  alone. Without it, the Issue is based on the target branch.
- \`Spec:\` the Spec's path from the repo root, e.g. \`Spec: .scratch/<feature>/spec.md\`.
  Without it, \`spec.md\` next to the \`issues/\` directory is used.
- \`Model:\` optional; overrides the configured model for this Issue only, e.g. \`Model: claude-sonnet-5-5\`.
  Put it above any \`## Comments\` heading; below it, it is ignored.

Each label may also be written in bold, \`**Status:** ready-for-agent\` or \`**Status**: ready-for-agent\`.
A Run keeps the style it finds: when it rewrites a bold line, the line stays bold. A line it adds (\`Stacked on:\`,
\`Pull Request:\`, \`Paused session:\`, \`Paused stage:\`) follows the style of the header around it: it is bold when the
\`Status:\` or \`Blocked by:\` line is.

The rest of the file describes the work: what to build, and a checklist of acceptance criteria.

## Statuses

Set by you:

- \`needs-triage\`: not yet evaluated.
- \`ready-for-agent\`: fully specified. A Run picks the lowest-numbered unblocked one.
- \`ready-for-human\`: needs a person. A Run also sets it when the Gate fails, leaving the branch as it is.
- \`wontfix\`: will not be done.

Set by a Run:

- \`in-progress\`: a Run is working on it.
- \`paused\`: the Run hit the usage limit. The next Run resumes it before any new Issue.
  The \`Paused session:\` and \`Paused stage:\` lines record where to continue; leave them alone.
- \`needs-info\`: the Review Session believes the Spec itself is wrong. Read its comment, fix the Spec or Issue, and set \`ready-for-agent\` again.
- \`awaiting-merge\`: passed the Gate. Review and merge \`issue/NN-slug\` yourself. With \`"pullRequest": true\` in the
  config, the Run publishes it as a Pull Request and records the URL on a \`Pull Request:\` line; leave that line alone.
- \`done\`: merged, detected at the start of the next Run: its Pull Request is merged on GitHub or, without one,
  its branch is merged into the target branch.

## Comments

A Run appends Non-critical Findings, Gate failures and token usage under a \`## Comments\` heading at the
bottom of the file, creating it if needed.
`;

/**
 * The Project layer skeleton. Its guidance and examples are HTML comments, which the loader drops,
 * so the layer adds no rules until the user writes some.
 */
const PROJECT_CODING_STANDARDS_SKELETON = `# Project Coding Standards

<!--
Rules specific to this codebase. The Review Session checks every change against them, on top of
the Preset layer (shipped with sandcastle-pro) and your Personal layer
(~/.config/sandcastle-pro/CODING_STANDARDS.md). When rules conflict, this file wins.

Write one rule per list item. Delete the headings you don't need, or add your own.
Text inside HTML comments, like this one, is ignored.

Breaking a rule in this file is a Non-critical Finding: it is logged on the Issue for you to decide.
Only rules under the "## Must" heading at the bottom are fixed automatically.
-->

## Naming

<!--
- Database tables are plural snake_case, e.g. \`order_items\`.
- React components are PascalCase and live in a file of the same name.
-->

## Structure

<!--
- HTTP handlers only parse input and call a service; business logic lives in \`src/services/\`.
- No module in \`src/domain/\` imports from \`src/infra/\`.
-->

## Testing

<!--
- Every bug fix comes with a test that fails without the fix.
- Tests use the in-memory store, never the real database.
-->

## Must

<!--
Must Rules. Breaking one is a Critical Finding, which the Review Session fixes in the same pass,
so it costs tokens on every Issue that breaks it. Keep this list short: only rules worth that cost.

- Never log secrets, tokens or personal data.
- Every database migration is reversible.
-->
`;
