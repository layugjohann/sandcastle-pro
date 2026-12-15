import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

/** What `init` asks of the machine it runs on. Production uses {@link systemHost}; tests pass a fake. */
export interface Host {
  /** The running Node version, e.g. `"20.11.1"`. */
  nodeVersion(): string;
  /** The path of `command` on `PATH`, or `undefined` when it isn't installed. */
  commandPath(command: string): Promise<string | undefined>;
  /** Whether `gh auth status` succeeds. Asked only when `gh` is installed. */
  ghLoggedIn(): Promise<boolean>;
  /**
   * Runs `claude setup-token` interactively and resolves to the token it creates, or `undefined` when it
   * fails, is cancelled, or prints no token. The token is never shown by this Host.
   */
  setupToken(): Promise<string | undefined>;
}

/** The real machine: runs `which` (`where` on Windows) and `gh auth status`. */
export const systemHost: Host = {
  nodeVersion: () => process.versions.node,
  async commandPath(command) {
    try {
      const lookup = process.platform === "win32" ? "where" : "which";
      // `where` lists every match, one per line; the first is the one that runs.
      const path = (await exec(lookup, [command])).stdout.split(/\r?\n/)[0]!.trim();
      return path === "" ? undefined : path;
    } catch {
      return undefined; // Not on PATH.
    }
  },
  async ghLoggedIn() {
    try {
      await exec("gh", ["auth", "status"]);
      return true;
    } catch {
      return false;
    }
  },
  setupToken,
};

/** The OAuth token `claude setup-token` prints. */
const TOKEN = /sk-ant-oat\d*-[A-Za-z0-9_-]+/g;
/** The end of the output when it may be the start of a token whose rest hasn't arrived yet. */
const PARTIAL_TOKEN = /(?:s(?:k(?:-(?:a(?:n(?:t(?:-[A-Za-z0-9_-]*)?)?)?)?)?)?)$/;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g;

/**
 * Runs `claude setup-token` on the terminal, so the user can log in. Its output is shown with the token
 * replaced by a placeholder, and the token is taken from it. Ctrl-C cancels the command, not `init`.
 */
function setupToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = "";
    let pending = "";
    const show = (text: string) => process.stdout.write(text.replace(TOKEN, "<token hidden>"));
    const ignoreInterrupt = () => {};
    process.on("SIGINT", ignoreInterrupt);
    let child;
    try {
      child = spawn("claude", ["setup-token"], { stdio: ["inherit", "pipe", "inherit"] });
    } catch {
      process.off("SIGINT", ignoreInterrupt);
      return resolve(undefined);
    }
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      output += chunk;
      pending += chunk;
      // Hold back what may be the start of a token, so it is never shown in two pieces.
      const held = PARTIAL_TOKEN.exec(pending)?.[0] ?? "";
      show(pending.slice(0, pending.length - held.length));
      pending = held;
    });
    let settled = false;
    const finish = (token: string | undefined) => {
      if (settled) return;
      settled = true;
      process.off("SIGINT", ignoreInterrupt);
      show(pending);
      pending = "";
      resolve(token);
    };
    child.on("error", () => finish(undefined));
    child.on("close", (code) => {
      const tokens = code === 0 ? output.replace(ANSI, "").match(TOKEN) : null;
      finish(tokens?.at(-1));
    });
  });
}
