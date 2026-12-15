/**
 * The production Agent: maps an Agent call onto Sandcastle's `run()`.
 * Kept thin on purpose. Reading the stream (usage, Findings, body) has automated tests; the rest is checked by hand with one real Run.
 *
 * The usage limit: Sandcastle fails a call on any error Claude reports, and then neither captures the
 * session to the host nor keeps it resumable. So when Claude reports the usage limit, the adapter turns
 * that error into the completion signal: Sandcastle ends the call as a success, captures the session and
 * preserves a dirty worktree, and the adapter returns limit-reached for the Run Workflow to pause on.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claudeCode, run, type AgentProvider, type SandboxProvider } from "@ai-hero/sandcastle";
import { AgentCallError, SEVERITIES, type Agent, type AgentCall, type AgentResult, type Finding, type Review, type Severity, type TokenUsage } from "./agent.js";
import type { Auth } from "./auth.js";
import { CONFIG_FILE, isObject, type SandboxChoice } from "./config.js";
import { sumUsage } from "./usage.js";

/** Sandcastle's default completion signal: the agent prints it to end the iteration loop early. */
const COMPLETION_SIGNAL = "<promise>COMPLETE</promise>";

export interface SandcastleAgentOptions {
  repoDir: string;
  sandbox: SandboxChoice;
  auth: Auth;
}

/** Whether an error Claude reported is the usage limit rather than some other failure. */
export function isUsageLimitMessage(message: string): boolean {
  return /usage limit|limit reached|hit your (usage )?limit/i.test(message);
}

export function createSandcastleAgent({ repoDir, sandbox, auth }: SandcastleAgentOptions): Agent {
  return {
    async run(call: AgentCall): Promise<AgentResult> {
      const provider = claudeCode(call.model, { effort: call.effort, env: auth.env });
      const watch = watchStream(sandboxedClaudeCode(provider, sandbox === "native" ? developerBin() : undefined));
      // Read after run(): Claude reports the session id during the call.
      const session = () => watch.sessionId ?? call.resumeSession;
      let result;
      try {
        result = await run({
          cwd: repoDir,
          name: call.stage,
          agent: watch.provider,
          sandbox: await sandboxProvider(sandbox, repoDir),
          prompt: `${call.prompt}\nWhen the work is finished, print ${COMPLETION_SIGNAL} on its own line.\n`,
          // Sandcastle resumes a session for exactly one iteration.
          maxIterations: call.resumeSession ? 1 : call.maxIterations,
          resumeSession: call.resumeSession,
          completionSignal: COMPLETION_SIGNAL,
          // The Run Workflow has already created the Issue's branch.
          branchStrategy: { type: "branch", branch: call.branch },
          logging: { type: "stdout" },
        });
      } catch (error) {
        // Resumable only if Sandcastle captured the session to the host before failing.
        const sessionId = session();
        const resumable = sessionId !== undefined && (await provider.sessionStorage?.existsOnHost(repoDir, sessionId));
        const message = error instanceof Error ? error.message : String(error);
        throw new AgentCallError(message, resumable ? sessionId : undefined, { cause: error, finished: watch.signaled });
      }
      const usage = callUsage(watch.results, result.iterations.length);
      if (watch.limitHit) {
        const sessionId = session();
        // The body writer is never resumed, so it needs no session to report the limit.
        if (call.stage === "body-writer") return { kind: "limit-reached", sessionId: sessionId ?? "", usage };
        if (!sessionId) throw new AgentCallError(`Claude hit the usage limit in the ${call.stage} but reported no session to resume.`);
        return { kind: "limit-reached", sessionId, usage };
      }
      // Sandcastle keeps only the last `result` line, so a later turn without the signal, the body or the Findings
      // would hide them: all three are read from the whole stream instead.
      if (call.stage === "implementer") return { kind: "completed", usage, finished: watch.signaled || result.completionSignal !== undefined };
      if (call.stage === "body-writer") return { kind: "completed", usage, body: parseBody(watch.outputs) };
      return { kind: "completed", usage, review: parseReview(watch.outputs) };
    },
  };
}

interface StreamWatch {
  provider: AgentProvider;
  /** The last session id Claude reported in this call. */
  sessionId?: string;
  limitHit: boolean;
  /** Whether Claude printed the completion signal anywhere in its stream. */
  signaled: boolean;
  /** The end of the text seen so far, so a signal split across two events is still found. */
  tail: string;
  /** Each result line Claude printed, in order. */
  results: ResultLine[];
  /** Each text Claude wrote, in order: every assistant message and every result line, across all iterations. */
  outputs: string[];
}

/**
 * Wraps the provider's stream parser for one call: remembers the session id and whether Claude printed the
 * completion signal, and turns a usage-limit error into the completion signal so Sandcastle ends the call
 * cleanly. Other errors pass through.
 */
export function watchStream(provider: AgentProvider): StreamWatch {
  let iteration = 0;
  const watch: StreamWatch = {
    limitHit: false,
    signaled: false,
    tail: "",
    results: [],
    outputs: [],
    provider: {
      ...provider,
      buildPrintCommand(options) {
        // Sandcastle builds one print command per iteration, so this counts them.
        iteration++;
        return provider.buildPrintCommand(options);
      },
      parseStreamLine(line) {
        const usage = resultUsage(line);
        if (usage) watch.results.push({ iteration, ...usage });
        return provider.parseStreamLine(line).map((event) => {
          if (event.type === "session_id") watch.sessionId = event.sessionId;
          if (event.type === "text" || event.type === "result") {
            const text = event.type === "text" ? event.text : event.result;
            watch.outputs.push(text);
            const seen = watch.tail + text;
            if (seen.includes(COMPLETION_SIGNAL)) watch.signaled = true;
            watch.tail = seen.slice(-COMPLETION_SIGNAL.length);
          }
          if (event.type !== "error" || !isUsageLimitMessage(event.message)) return event;
          watch.limitHit = true;
          return { type: "text", text: `\n${COMPLETION_SIGNAL}\n` };
        });
      },
    },
  };
  return watch;
}

/**
 * Claude Code keeps its temp files in `/tmp/claude-<uid>`, which the native sandbox can't write to, and on macOS
 * a bare `mktemp` ignores `TMPDIR` and uses the per-user temp dir, which Seatbelt also blocks. zsh writes
 * here-document temp files under `TMPPREFIX` (default `/tmp/zsh`), not `TMPDIR`, so every `<<EOF` failed.
 * Point all three at the sandbox's own private `TMPDIR` instead; the shell expands it inside the sandbox.
 *
 * Claude also exits non-zero after reporting an error in its stream, and Sandcastle fails on the exit code
 * before looking at the stream. So a non-zero exit becomes 0 only when Claude reported the error in its result line;
 * Sandcastle still fails on that error unless `watchStream` finds it is the usage limit.
 *
 * `developerBin`, when given, goes on `PATH` just before `/usr/bin` (see `developerBin`).
 */
function sandboxedClaudeCode(provider: AgentProvider, developerBin?: string): AgentProvider {
  return {
    ...provider,
    buildPrintCommand(options) {
      const built = provider.buildPrintCommand(options);
      const command = [
        ...(developerBin ? [beforeUsrBin(developerBin)] : []),
        `tmp="\${TMPDIR:-/tmp}"; out=$(mktemp "$tmp/sandcastle-out.XXXXXX") && code_file=$(mktemp "$tmp/sandcastle-code.XXXXXX") || exit 1`,
        `{ CLAUDE_CODE_TMPDIR="$TMPDIR" TMPPREFIX="$TMPDIR/zsh" ${built.command}; echo $? > "$code_file"; } | tee "$out"`,
        `code=$(cat "$code_file"); code=\${code:-1}`,
        // Claude does not print `type` first in its result line, so both keys are matched anywhere on the line.
        `if [ "$code" -ne 0 ] && grep '"type":"result"' "$out" | grep -q '"is_error":true'; then code=0; fi`,
        `rm -f "$out" "$code_file"`,
        `exit "$code"`,
      ].join("\n");
      return { ...built, command };
    },
  };
}

/**
 * The host's `$(xcode-select -p)/usr/bin` on macOS, or undefined elsewhere or when it can't be found.
 * `/usr/bin/make` and the other developer tools there are `xcrun` shims, which fail under Seatbelt: `xcrun` can't
 * write its cache (it ignores `TMPDIR`), then runs `xcodebuild`, which Seatbelt stops loading its frameworks.
 * The real binaries in this dir run fine, and the sandbox can already read it.
 */
function developerBin(): string | undefined {
  if (process.platform !== "darwin") return undefined;
  try {
    const dir = join(execFileSync("xcode-select", ["-p"], { encoding: "utf8" }).trim(), "usr", "bin");
    return existsSync(dir) ? dir : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A shell line that puts `dir` on `PATH` just before `/usr/bin`, so it replaces the shims there.
 * Not first: the dir also holds Xcode's own `python3`, `pip3` and `git`, which must not hide the host's earlier ones.
 * Without `/usr/bin` on `PATH` there are no shims to replace, and `PATH` is left alone.
 */
export function beforeUsrBin(dir: string): string {
  const quoted = `'${dir.replace(/'/g, "'\\''")}'`;
  // Parameter expansion only: without `/usr/bin` on `PATH`, `sed` and friends aren't found.
  return [
    `p=":$PATH:"`,
    `case "$p" in *:/usr/bin:*) p="\${p%%:/usr/bin:*}:"${quoted}":/usr/bin:\${p#*:/usr/bin:}";; esac`,
    `p="\${p#:}"`,
    `export PATH="\${p%:}"`,
  ].join("; ");
}

/**
 * Paths at the repo root that a toolchain reads when it walks up from the worktree looking for a project root or
 * installed packages. Sandcastle puts worktrees under `<repo>/.sandcastle/worktrees/`, so that walk reaches the main
 * checkout, which the native sandbox otherwise denies: `uv run` fails on the repo's `pyproject.toml`, and a worktree
 * without its own `node_modules` cannot resolve the main checkout's. A worktree's own install still takes precedence.
 */
const PARENT_PROJECT_PATHS = ["pyproject.toml", "uv.toml", "node_modules"];

/**
 * The native sandbox for this OS, or Docker. Imported lazily so only the chosen provider loads.
 * A native sandbox can read the repo root's project paths that exist; Sandcastle rejects a mount that doesn't.
 */
async function sandboxProvider(choice: SandboxChoice, repoDir: string): Promise<SandboxProvider> {
  if (choice === "docker") return (await import("@ai-hero/sandcastle/sandboxes/docker")).docker();
  const mounts = PARENT_PROJECT_PATHS.map((file) => join(repoDir, file))
    .filter((path) => existsSync(path))
    .map((path) => ({ hostPath: path, sandboxPath: path, readonly: true }));
  if (process.platform === "darwin") return (await import("@ai-hero/sandcastle/sandboxes/seatbelt")).seatbelt({ mounts });
  if (process.platform === "linux") return (await import("@ai-hero/sandcastle/sandboxes/bwrap")).bwrap({ mounts });
  throw new Error(`No native sandbox for ${process.platform}. Set "sandbox": "docker" in ${CONFIG_FILE}.`);
}

/** The usage a Claude `result` line reports, with the iteration it was printed in. */
export interface ResultLine {
  iteration: number;
  /** The line's `usage`: a running total within one turn. */
  usage?: TokenUsage;
  /** The line's `modelUsage`, summed over every model: a running total for the whole process. */
  total?: TokenUsage;
}

/**
 * The usage of a call that ran `iterations` iterations: the sum over its iterations, or undefined when any iteration
 * printed no result line, since its total would then be too low.
 *
 * An iteration is one Claude process. It usually prints one result line, whose `usage` covers the session. When a
 * background command finishes after Claude's report, Claude takes another turn and prints another result line. Claude
 * Code documents `modelUsage` as the running total of the process ("read the latest result rather than summing across
 * results") but `usage` as possibly per-turn, so such an iteration counts the last line's `modelUsage`.
 */
export function callUsage(results: readonly ResultLine[], iterations: number): TokenUsage | undefined {
  const usages: TokenUsage[] = [];
  for (let i = 1; i <= iterations; i++) {
    const lines = results.filter((r) => r.iteration === i);
    const usage = lines.length === 1 ? lines[0]!.usage : lines.at(-1)?.total;
    if (!usage) return undefined;
    usages.push(usage);
  }
  return sumUsage(usages);
}

/**
 * The usage a Claude `result` stream line reports, or undefined for any other line.
 * Not Sandcastle's `IterationUsage`: that is the last assistant message's usage, one API call out of many.
 */
export function resultUsage(line: string): Omit<ResultLine, "iteration"> | undefined {
  // Claude does not print `type` first, so the line is matched on its parsed type.
  if (!line.startsWith("{") || !line.includes('"type":"result"')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isObject(parsed) || parsed.type !== "result") return undefined;
  const usage = isObject(parsed.usage) ? tokenUsage(parsed.usage, "input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens") : undefined;
  const perModel = isObject(parsed.modelUsage) ? Object.values(parsed.modelUsage) : [];
  const models = perModel.map((m) => (isObject(m) ? tokenUsage(m, "inputTokens", "outputTokens", "cacheCreationInputTokens", "cacheReadInputTokens") : undefined));
  const total = models.length > 0 && models.every((m) => m !== undefined) ? sumUsage(models as TokenUsage[]) : undefined;
  return usage || total ? { usage, total } : undefined;
}

/** Token counts from `u` under the given keys, or undefined when the input or output count is missing. */
function tokenUsage(u: Record<string, unknown>, input: string, output: string, cacheCreation: string, cacheRead: string): TokenUsage | undefined {
  const count = (value: unknown) => (typeof value === "number" ? value : undefined);
  const inputTokens = count(u[input]);
  const outputTokens = count(u[output]);
  if (inputTokens === undefined || outputTokens === undefined) return undefined;
  return { inputTokens, outputTokens, cacheCreationTokens: count(u[cacheCreation]), cacheReadTokens: count(u[cacheRead]) };
}

/**
 * The last valid Findings block in the Review Session's output, as the review prompt asks for, from any turn: a later
 * turn without one, or with a malformed one, does not hide it. Undefined when there is none, which the Run Workflow
 * treats as a failed review.
 */
export function parseReview(outputs: readonly string[]): Review | undefined {
  return lastValid(outputs, (raw) => {
    const { findings, specDisagreements } = raw;
    if (!Array.isArray(findings) || !findings.every(isFinding)) return undefined;
    if (!Array.isArray(specDisagreements) || !specDisagreements.every((d) => typeof d === "string")) return undefined;
    return { findings, specDisagreements };
  });
}

/**
 * The body writer's Pull Request body, from the last valid fenced `json` block in any turn of its output.
 * Undefined when there is none, which the Run Workflow answers with the deterministic body.
 */
export function parseBody(outputs: readonly string[]): string | undefined {
  return lastValid(outputs, ({ body }) => (typeof body === "string" && body.trim() !== "" ? body : undefined));
}

/** The last fenced `json` block across `outputs` that `read` accepts, read with `read`. */
function lastValid<T>(outputs: readonly string[], read: (raw: Record<string, unknown>) => T | undefined): T | undefined {
  const blocks = outputs.flatMap(jsonBlocks);
  for (let i = blocks.length - 1; i >= 0; i--) {
    const value = read(blocks[i]!);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Every fenced `json` block in `text` that holds a JSON object, in order. A JSON string can't hold a raw newline,
 * so a fence inside one, as in a body with a diagram, can't end the block early.
 */
function jsonBlocks(text: string): Record<string, unknown>[] {
  return [...text.matchAll(/(`{3,})json[ \t]*\n([\s\S]*?)\n\1/g)].flatMap((block) => {
    try {
      const raw: unknown = JSON.parse(block[2]!);
      return isObject(raw) ? [raw] : [];
    } catch {
      return [];
    }
  });
}

function isFinding(value: unknown): value is Finding {
  if (!isObject(value)) return false;
  const { severity, fixed, description } = value;
  return SEVERITIES.includes(severity as Severity) && typeof fixed === "boolean" && typeof description === "string";
}
