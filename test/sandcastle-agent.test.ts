import { execFileSync } from "node:child_process";
import { claudeCode } from "@ai-hero/sandcastle";
import { describe, expect, it } from "vitest";
import { beforeUsrBin, callUsage, parseBody, parseReview, resultUsage, watchStream } from "../src/sandcastle-agent.js";

describe("beforeUsrBin", () => {
  const pathAfter = (dir: string, path: string) =>
    execFileSync("/bin/sh", ["-c", `${beforeUsrBin(dir)}; printf %s "$PATH"`], { encoding: "utf8", env: { PATH: path } });

  it("puts the dir just before /usr/bin, leaving earlier dirs first", () => {
    expect(pathAfter("/Dev/usr/bin", "/opt/homebrew/bin:/usr/bin:/bin")).toBe("/opt/homebrew/bin:/Dev/usr/bin:/usr/bin:/bin");
    expect(pathAfter("/Dev/usr/bin", "/usr/bin:/bin")).toBe("/Dev/usr/bin:/usr/bin:/bin");
    expect(pathAfter("/Dev/usr/bin", "/bin:/usr/bin")).toBe("/bin:/Dev/usr/bin:/usr/bin");
  });

  it("leaves PATH alone without /usr/bin, and keeps a dir with shell or sed metacharacters intact", () => {
    expect(pathAfter("/Dev/usr/bin", "/bin:/usr/bin/x")).toBe("/bin:/usr/bin/x");
    expect(pathAfter("/A & B's #1\\/bin", "/usr/bin")).toBe("/A & B's #1\\/bin:/usr/bin");
  });
});

describe("resultUsage", () => {
  it("reads the session total from Claude's result line, not one message's usage", () => {
    // Shape of a real `claude -p --output-format stream-json` result line, trimmed.
    const line = JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      num_turns: 3,
      usage: { input_tokens: 4, output_tokens: 246, cache_creation_input_tokens: 14129, cache_read_input_tokens: 30042 },
    });
    expect(resultUsage(line)?.usage).toEqual({ inputTokens: 4, outputTokens: 246, cacheCreationTokens: 14129, cacheReadTokens: 30042 });
  });

  it("ignores assistant lines, other output and result lines without usage", () => {
    const assistant = JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 2, output_tokens: 17 } } });
    expect(resultUsage(assistant)).toBeUndefined();
    expect(resultUsage("plain text")).toBeUndefined();
    expect(resultUsage('{"type":"result"')).toBeUndefined();
    expect(resultUsage(JSON.stringify({ type: "result", is_error: true }))).toBeUndefined();
  });
});

/** A Claude `assistant` stream line holding one text block. */
const assistant = (text: string) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } });

/** A Claude `result` stream line: `result` is the turn's last message; `usage` is per turn, `modelUsage` per process. */
const result = (text: string, turn: { input: number; output: number }, total: { input: number; output: number }) =>
  JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: text,
    usage: { input_tokens: turn.input, output_tokens: turn.output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    modelUsage: {
      "claude-opus-5-5": { inputTokens: total.input, outputTokens: total.output, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
    },
  });

const fenced = (value: unknown) => "Report.\n\n```json\n" + JSON.stringify(value, null, 2) + "\n```\n\n<promise>COMPLETE</promise>";

/** Feeds `lines` through the adapter's stream watch as one iteration, as Sandcastle does. */
function watched(lines: string[]) {
  const watch = watchStream(claudeCode("claude-opus-5-5"));
  watch.provider.buildPrintCommand({ prompt: "p", dangerouslySkipPermissions: true });
  for (const line of lines) watch.provider.parseStreamLine(line);
  return watch;
}

describe("a Review Session that takes a late turn", () => {
  const findings = { findings: [{ severity: "critical", fixed: true, description: "Off-by-one" }], specDisagreements: [] };
  // Shape of Review Session 5d374826: a report with Findings, then a background command finishes and Claude replies again.
  const lines = [
    assistant(fenced(findings)),
    result(fenced(findings), { input: 10, output: 100 }, { input: 10, output: 100 }),
    assistant("The check passed.\n\n<promise>COMPLETE</promise>"),
    result("The check passed.\n\n<promise>COMPLETE</promise>", { input: 2, output: 20 }, { input: 12, output: 120 }),
  ];

  it("keeps the Findings of an earlier turn when a later turn has none", () => {
    expect(parseReview(watched(lines).outputs)).toEqual(findings);
  });

  it("reports the usage of an iteration with two result lines from the last line's process total", () => {
    const watch = watched(lines);
    expect(callUsage(watch.results, 1)).toEqual({ inputTokens: 12, outputTokens: 120, cacheCreationTokens: 0, cacheReadTokens: 0 });
  });

  it("uses the last valid Findings block, skipping a later malformed one", () => {
    const later = { findings: [{ severity: "non-critical", fixed: false, description: "Tidy" }], specDisagreements: [] };
    const outputs = [fenced(findings), fenced(later), "```json\n{ not json\n```", fenced({ findings: "none" })];
    expect(parseReview(outputs)).toEqual(later);
  });

  it("returns no Findings when no turn has a valid block", () => {
    expect(parseReview(watched([assistant("Done."), result("Done.", { input: 1, output: 1 }, { input: 1, output: 1 })]).outputs)).toBeUndefined();
  });
});

describe("the body writer's body", () => {
  it("is kept when a later turn has no json block", () => {
    const body = "## What changed\n\n```mermaid\ngraph TD\n```";
    const watch = watched([assistant(fenced({ body })), assistant("Anything else?"), result("Anything else?", { input: 1, output: 1 }, { input: 2, output: 2 })]);
    expect(parseBody(watch.outputs)).toBe(body);
  });
});

describe("callUsage", () => {
  const usage = (n: number) => ({ inputTokens: n, outputTokens: n });

  it("sums one result line's usage per iteration", () => {
    expect(callUsage([{ iteration: 1, usage: usage(1) }, { iteration: 2, usage: usage(2) }], 2)).toMatchObject(usage(3));
  });

  it("is unknown when an iteration printed no result line, or several without a process total", () => {
    expect(callUsage([{ iteration: 1, usage: usage(1) }], 2)).toBeUndefined();
    expect(callUsage([{ iteration: 1, usage: usage(1) }, { iteration: 1, usage: usage(2) }], 1)).toBeUndefined();
  });
});
