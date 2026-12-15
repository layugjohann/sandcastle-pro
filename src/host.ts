import { execFile } from "node:child_process";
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
};
