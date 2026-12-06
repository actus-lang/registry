import type { ActionEnvironment } from "./inputs.js";
import { appendSummary, setOutput } from "./job-output.js";
import { commandData, markdownText } from "./markdown.js";

/** What an action's logic returns; `runAction` turns it into log lines, summary, outputs and an exit code. */
export interface ActionResult {
  readonly passed: boolean;
  /** Markdown for the job summary. */
  readonly summary: string;
  /** Lines for the log, one finding or fact each; a line is cut to one line before it is printed. */
  readonly lines: readonly string[];
  readonly outputs?: Readonly<Record<string, string>>;
}

export type ActionBody = (env: ActionEnvironment) => Promise<ActionResult>;
export type LogWriter = (text: string) => void;

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Runs an action's logic and reports it the way a runner expects: the log lines, the job summary
 * and the outputs; the exit code is 0 for a passed result and 1 otherwise. An error thrown by the
 * logic becomes an `::error::` line and a summary and exit code 1; the action never ends with a
 * stack trace. A line of the log never starts a workflow command: each is cut to one
 * line and starts with `- `, and the error line carries its text encoded.
 */
export async function runAction(env: ActionEnvironment, body: ActionBody, write: LogWriter = (text) => process.stdout.write(text)): Promise<number> {
  let result: ActionResult;
  try {
    result = await body(env);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    write(`::error::${commandData(reason)}\n`);
    await appendSummary(env, `## The action failed\n\n${markdownText(reason)}\n`);
    return 1;
  }
  for (const line of result.lines) write(`- ${oneLine(line)}\n`);
  await appendSummary(env, result.summary);
  for (const [name, value] of Object.entries(result.outputs ?? {})) await setOutput(env, name, value);
  return result.passed ? 0 : 1;
}
