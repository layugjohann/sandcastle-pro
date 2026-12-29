import { parseArgs } from "node:util";

/** The options `sandcastle-pro run` passes to `runWorkflow`. */
export interface RunArgs {
  spec?: string;
  /** Absent when `issue` is set. */
  count?: number;
  issue?: string;
}

/** Parses `sandcastle-pro run`'s arguments, or says why they are a usage error. */
export function parseRunArgs(args: string[]): RunArgs | { error: string } {
  // An unknown option throws, as it always has.
  const { values } = parseArgs({ args, options: { count: { type: "string" }, spec: { type: "string" }, issue: { type: "string" } } });
  const { spec, issue } = values;
  if (issue !== undefined) {
    if (spec === undefined) return { error: "--issue needs --spec, because Issue numbers repeat between Specs." };
    if (values.count !== undefined) return { error: "--issue can't be combined with --count: a Run with a named Issue works on that Issue alone." };
    if (!/^\d+$/.test(issue) || Number(issue) < 1) return { error: `--issue must be an Issue number such as 7 or 07, got ${JSON.stringify(issue)}.` };
    return { spec, issue };
  }
  const count = values.count === undefined ? 1 : Number(values.count);
  if (!Number.isInteger(count) || count < 1) return { error: `--count must be a positive whole number, got ${JSON.stringify(values.count)}.` };
  return spec === undefined ? { count } : { spec, count };
}
