import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";

/**
 * `output` is the full transcript: each command, what it printed and its exit code, up to the first failure.
 * `failed` is the command that failed and its exit code, when one did.
 */
export type GateResult = { passed: boolean; output: string; failed?: { command: string; code: number } };

/** Runs the Gate commands in order in `cwd`, stopping at the first failure. */
export async function runGate(commands: readonly string[], cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<GateResult> {
  const gateEnv = withoutNpmExecPath(env);
  let output = "";
  for (const command of commands) {
    const { code, text } = await runShell(command, cwd, gateEnv);
    output += `$ ${command}\n${text}${text === "" || text.endsWith("\n") ? "" : "\n"}(exit code ${code})\n`;
    if (code !== 0) return { passed: false, output, failed: { command, code } };
  }
  return { passed: true, output };
}

/**
 * `npx sandcastle-pro` (npm exec) prepends every `node_modules/.bin` from the main checkout up to `/`, and npm's
 * own `node-gyp-bin`. Left in, a Gate command could pass on a tool installed only in the main checkout, never on the
 * Issue's branch, and pass where it fails in the human's own shell. So the Gate gets the PATH npm started from.
 */
export function withoutNpmExecPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (env.npm_command === undefined || env.PATH === undefined) return env;
  const added = (dir: string) => /[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir) || /[\\/]node-gyp-bin[\\/]?$/.test(dir);
  return { ...env, PATH: env.PATH.split(delimiter).filter((dir) => !added(dir)).join(delimiter) };
}

function runShell(command: string, cwd: string, env: NodeJS.ProcessEnv): Promise<{ code: number; text: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { cwd, env, shell: true, stdio: ["ignore", "pipe", "pipe"] });
    let text = "";
    child.stdout.on("data", (chunk) => (text += chunk));
    child.stderr.on("data", (chunk) => (text += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, text }));
  });
}

/** Where Gate logs go, relative to the repo root. Git-ignored by `init`. */
export const GATE_LOGS_DIR = ".sandcastle/logs";

/**
 * Writes the Gate's full transcript to its own file `gate-<name>-<time>.log` under `.sandcastle/logs/`, after `header`
 * (what the Gate ran on) and the PATH it ran with, so a passing Gate leaves a record too. Returns the path relative to
 * the repo root.
 */
export async function writeGateLog(repoDir: string, name: string, header: readonly string[], gate: GateResult): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(GATE_LOGS_DIR, `gate-${name}-${stamp}.log`);
  const lines = [...header, `Gate ${gate.passed ? "passed" : "failed"}`, `PATH=${withoutNpmExecPath(process.env).PATH ?? ""}`];
  await mkdir(join(repoDir, GATE_LOGS_DIR), { recursive: true });
  await writeFile(join(repoDir, path), `${lines.join("\n")}\n\n${gate.output}`);
  return path;
}
