import { execFile, spawn } from "node:child_process";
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
   * Runs `claude setup-token` interactively and resolves to the token it creates, or `undefined` when it
   * fails, is cancelled, or prints no token. The token is never shown by this Host.
   */
  setupToken(): Promise<string | undefined>;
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
  setupToken,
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

/** The OAuth token `claude setup-token` prints. */
const TOKEN = /sk-ant-oat\d*-[A-Za-z0-9_-]+/g;
/** Spaces and terminal escape codes, which may sit between a token's end and a line break. */
const GAP = String.raw`(?:\u001b\[[0-9;?]*[ -/]*[@-~]|[ \t\r])*`;
/**
 * A token as shown, with the rest of it on the following lines: piped output is wrapped at a fixed width,
 * which a token can be longer than.
 */
const SHOWN_TOKEN = new RegExp(String.raw`${TOKEN.source}(?:${GAP}\n${GAP}[A-Za-z0-9_-]+(?=${GAP}(?:\n|$)))*`, "g");
/** The end of the output when it is a token that may continue on the next line once more output arrives. */
const OPEN_TOKEN = new RegExp(String.raw`${SHOWN_TOKEN.source}${GAP}\n?${GAP}$`);
/** The end of the output when it may be the start of a token whose rest hasn't arrived yet. */
const PARTIAL_TOKEN = /(?:s(?:k(?:-(?:a(?:n(?:t(?:-[A-Za-z0-9_-]*)?)?)?)?)?)?)$/;
/** A token's end, in output without escape codes, when its next line looks like the token's wrapped rest. */
const WRAPPED_REST = /^[ \t\r]*\n[ \t]*[A-Za-z0-9_-]+[ \t\r]*(?:\n|$)/;
// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)/g;

const KEPT_AROUND_TOKEN = new RegExp(`${ANSI.source}|\n`, "g");

/** `text` with each token replaced by a placeholder, keeping the escape codes and line breaks around its pieces. */
function hideTokens(text: string): string {
  return text.replace(SHOWN_TOKEN, (shown) => `<token hidden>${(shown.match(KEPT_AROUND_TOKEN) ?? []).join("")}`);
}

/**
 * The last token in `output`, or `undefined` when there is none or it may have been wrapped across lines,
 * since then only part of it would be taken.
 */
function lastToken(output: string): string | undefined {
  const text = output.replace(ANSI, "");
  const last = [...text.matchAll(TOKEN)].at(-1);
  if (last === undefined) return undefined;
  return WRAPPED_REST.test(text.slice(last.index + last[0].length)) ? undefined : last[0];
}

/**
 * Runs `claude setup-token` on the terminal, so the user can log in. Its output is shown with the token
 * replaced by a placeholder, and the token is taken from it. Ctrl-C cancels the command, not `init`.
 */
function setupToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    let output = "";
    let pending = "";
    const show = (text: string) => process.stdout.write(hideTokens(text));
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
      // Hold back what may be part of a token, so no piece of it is shown before the rest arrives.
      const heldFrom = Math.min(OPEN_TOKEN.exec(pending)?.index ?? pending.length, PARTIAL_TOKEN.exec(pending)?.index ?? pending.length);
      show(pending.slice(0, heldFrom));
      pending = pending.slice(heldFrom);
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
      finish(code === 0 ? lastToken(output) : undefined);
    });
  });
}
