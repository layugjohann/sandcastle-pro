import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { loadConfig } from "./config.js";
import { runGate, writeGateLog } from "./gate.js";

const exec = promisify(execFile);

/** Exit codes of `sandcastle-pro gate`. A config or checkout problem is neither a passing nor a failing Gate. */
export const GATE_EXIT = { passed: 0, failed: 1, error: 2 } as const;

export interface GateCommandOptions {
  /** Any directory in the checkout; the Gate runs in the checkout's root. */
  cwd: string;
  log?: (line: string) => void;
  /** Where problems that stop the Gate from running go. Defaults to `console.error`. */
  error?: (line: string) => void;
  env?: NodeJS.ProcessEnv;
}

/**
 * `sandcastle-pro gate`: runs the configured Gate commands, in order, in the root of the current checkout, with the
 * same code as the Gate in a Run, and saves the transcript with the other Gate logs. Touches no Issue file, commits and
 * pushes nothing. Returns the exit code: 0 passed, 1 failed, 2 when the Gate could not run (no checkout, bad config).
 */
export async function runGateCommand(options: GateCommandOptions): Promise<number> {
  const log = options.log ?? ((line: string) => console.log(line));
  const error = options.error ?? ((line: string) => console.error(line));

  let root: string;
  try {
    root = await git(options.cwd, "rev-parse", "--show-toplevel");
  } catch {
    error(`${options.cwd} is not in a git checkout, so there is nothing to run the Gate on.`);
    return GATE_EXIT.error;
  }
  let gate: string[];
  try {
    gate = (await loadConfig(root)).gate;
  } catch (e) {
    error(e instanceof Error ? e.message : String(e));
    return GATE_EXIT.error;
  }

  const branch = await git(root, "rev-parse", "--abbrev-ref", "HEAD").catch(() => "HEAD");
  const commit = await git(root, "rev-parse", "--short", "HEAD").catch(() => "no commit yet");
  // Checked before the Gate runs, so the files its commands write never count.
  const dirty = (await git(root, "status", "--porcelain")) !== "";
  const at = branch === "HEAD" ? `detached HEAD at ${commit}` : `branch ${branch} at ${commit}`;
  if (dirty) log(`The checkout has uncommitted changes; the Gate runs on them anyway, as they are in ${root}.`);
  log(`Running the Gate on ${at} in ${root}.`);

  const result = await runGate(gate, root, options.env);
  const header = [`Checkout ${root}, ${at}${dirty ? ", with uncommitted changes" : ""}`];
  const path = await writeGateLog(root, "checkout", header, result);
  log(result.output.trimEnd());
  log(`Gate log: ${path}`);
  if (result.passed) {
    log(`Gate passed: all ${gate.length} command(s) exited 0.`);
    return GATE_EXIT.passed;
  }
  const { command, code } = result.failed!;
  log(`Gate failed: \`${command}\` exited with code ${code}.`);
  return GATE_EXIT.failed;
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd })).stdout.trim();
}
