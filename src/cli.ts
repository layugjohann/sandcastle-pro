#!/usr/bin/env node
/** `npx sandcastle-pro <command>`. Only wires the modules together. */
import { parseArgs } from "node:util";
import { resolveAuth } from "./auth.js";
import { loadConfig, SANDBOXES, type SandboxChoice } from "./config.js";
import { GATE_EXIT, runGateCommand } from "./gate-command.js";
import { initProject } from "./init.js";
import { checkIssue, checkSpec } from "./issue-store.js";
import { parseRunArgs } from "./run-args.js";
import { runWorkflow, type IssueResult } from "./run-workflow.js";
import { createSandcastleAgent } from "./sandcastle-agent.js";
import { withTerminalPrompt } from "./terminal-prompt.js";

const USAGE = `Usage: npx sandcastle-pro init [--gate CMD ...] [--sandbox native|docker] [--non-interactive]
       npx sandcastle-pro run [--spec FEATURE] [--count N | --issue NN [--reimplement]]
       npx sandcastle-pro gate

  init   Make this project ready for Runs. Never overwrites an existing file.
         Checks Node, git and gh, naming each fix, and ends with the steps still left to do.
         Detects Gate commands from package scripts, Python project config and Makefile targets,
         and asks you to confirm or edit them. When origin is on GitHub and gh is logged in,
         offers to publish each Issue that passes the Gate as a Pull Request. Without .sandcastle/.env,
         offers to run claude setup-token and save the token there.
         --gate CMD          a Gate command instead of the detected ones; repeat for each, in the order they run
         --non-interactive   never ask: use the detected Gate commands (also the default without a terminal)
         --sandbox native    Seatbelt on macOS, bubblewrap on Linux (the default there)
         --sandbox docker    Docker, for stronger isolation (the default on other OSes)

  run    Work through the next ready Issue: Implementer, Review Session, then the Gate.
         --spec FEATURE  work only on the Issues of the Spec in .scratch/FEATURE/: catch-up, resuming,
                         picking and the Stack ignore every other Spec's Issues
         --count N       process up to N Issues, one after another (default 1)
         --issue NN      after catch-up, work on Issue NN of the --spec Spec alone (7 and 07 are the same),
                         even when lower-numbered or paused Issues are ready; an Issue that can't start is refused
                         with the reason, and no other Issue is built instead. Needs --spec; not with --count
         --reimplement   run the Implementer on the --issue Issue even when its branch already has commits, as for
                         an Issue you corrected after it failed; the commits stay and the Implementer adds to them.
                         Without it, such a branch skips the Implementer. A paused Issue is resumed as usual. Needs --issue
         Issues start from the branch that is checked out, and their Pull Requests target it.
         At the usage limit the Issue is paused and the Run stops; the next run resumes it first.

  gate   Run the configured Gate commands in order, in the root of the current checkout, as a Run's Gate does,
         stopping at the first failure. Needs no Issue, agent or token, and changes no Issue file, commits nothing
         and pushes nothing. Uncommitted changes are named and included. The full output goes to .sandcastle/logs/.
         Exits 0 when every command passed, 1 when one failed (the last line names it), and 2 when the config is
         missing or invalid.`;

/**
 * The outcomes that make `run` exit 1, as the README lists them. An Issue sent back because its Base Issue is no longer
 * the top of the Stack is not one: nothing failed, the Stack moved on.
 */
const FAILED = new Set<IssueResult["outcome"]>(["gate-failed", "critical-unfixed", "review-failed", "base-missing", "base-conflict"]);

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === "init") return init(rest);
  if (command === "gate") {
    if (rest.length > 0) {
      console.error(`gate takes no arguments, got ${rest.join(" ")}.\n\n${USAGE}`);
      return GATE_EXIT.error;
    }
    // An unexpected error (say, the log can't be written) must not exit 1, which a caller would read as a failing Gate.
    return runGateCommand({ cwd: process.cwd() }).catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      return GATE_EXIT.error;
    });
  }
  if (command !== "run") {
    console.error(command ? `Unknown command: ${command}\n\n${USAGE}` : USAGE);
    return 2;
  }
  const args = parseRunArgs(rest);
  if ("error" in args) {
    console.error(`${args.error}\n\n${USAGE}`);
    return 2;
  }

  const repoDir = process.cwd();
  // Before the token is read, so a mistyped Spec or Issue number is named at once.
  if (args.spec !== undefined) await checkSpec(repoDir, args.spec);
  if (args.issue !== undefined) await checkIssue(repoDir, args.spec!, args.issue);
  const config = await loadConfig(repoDir);
  // Checked before any Issue changes status, so a missing token never leaves an Issue in-progress.
  const auth = resolveAuth(repoDir);
  const agent = createSandcastleAgent({ repoDir, sandbox: config.sandbox, auth });
  const result = await runWorkflow({ repoDir, agent, config, ...args });
  return result.refused !== undefined || result.issues.some((r) => FAILED.has(r.outcome)) ? 1 : 0;
}

async function init(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: { gate: { type: "string", multiple: true }, sandbox: { type: "string" }, "non-interactive": { type: "boolean" } },
  });
  if (values.sandbox !== undefined && !SANDBOXES.includes(values.sandbox as SandboxChoice)) {
    console.error(`--sandbox must be one of ${SANDBOXES.join(", ")}, got ${JSON.stringify(values.sandbox)}.`);
    return 2;
  }
  const options = { repoDir: process.cwd(), gate: values.gate, sandbox: values.sandbox as SandboxChoice | undefined };
  const interactive = !values["non-interactive"] && process.stdin.isTTY === true;
  await (interactive ? withTerminalPrompt((ask) => initProject({ ...options, ask })) : initProject(options));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
