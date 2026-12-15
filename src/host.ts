import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DeleteHeadBranches } from "./publisher.js";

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
   * Reads the "Automatically delete head branches" setting of `repo` (`owner/name`) through `gh`. Returns `unknown`
   * instead of throwing when it can't be read.
   */
  deletesHeadBranches(repo: string): Promise<DeleteHeadBranches>;
  /** Turns that setting on for `repo` through `gh api`. Throws, with gh's message, when the change fails. */
  turnOnDeleteHeadBranches(repo: string): Promise<void>;
}

/** The real machine: runs `which` (`where` on Windows) and `gh`. */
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
  async deletesHeadBranches(repo) {
    try {
      const { stdout } = await exec("gh", ["repo", "view", repo, "--json", "deleteBranchOnMerge"]);
      const { deleteBranchOnMerge } = JSON.parse(stdout) as { deleteBranchOnMerge?: unknown };
      if (deleteBranchOnMerge === true) return "on";
      if (deleteBranchOnMerge === false) return "off";
      return "unknown";
    } catch {
      return "unknown";
    }
  },
  async turnOnDeleteHeadBranches(repo) {
    try {
      // `-F` sends `true` as a JSON boolean, which the field needs.
      await exec("gh", ["api", "--method", "PATCH", `repos/${repo}`, "-F", "delete_branch_on_merge=true", "--silent"]);
    } catch (error) {
      const stderr = (error as { stderr?: unknown }).stderr;
      const detail = typeof stderr === "string" && stderr.trim() !== "" ? stderr.trim() : (error as Error).message;
      throw new Error(detail, { cause: error });
    }
  },
};
