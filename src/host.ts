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

/** The real machine: runs `which` and `gh auth status`. */
export const systemHost: Host = {
  nodeVersion: () => process.versions.node,
  async commandPath(command) {
    try {
      const path = (await exec("which", [command])).stdout.trim();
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
