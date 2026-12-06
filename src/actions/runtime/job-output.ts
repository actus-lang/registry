import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
import type { ActionEnvironment } from "./inputs.js";

/** Appends Markdown to the job summary (`GITHUB_STEP_SUMMARY`); does nothing outside a runner. */
export async function appendSummary(env: ActionEnvironment, markdown: string): Promise<void> {
  const path = env["GITHUB_STEP_SUMMARY"];
  if (path === undefined || path === "") return;
  await appendFile(path, markdown.endsWith("\n") ? markdown : `${markdown}\n`);
}

/**
 * Sets an output of the step (`GITHUB_OUTPUT`). A one-line value is written as `name=value`; a
 * value with a line break uses the heredoc form, with a random delimiter that the value does not
 * contain, so a value can never end the output early or start another one.
 */
export async function setOutput(env: ActionEnvironment, name: string, value: string): Promise<void> {
  const path = env["GITHUB_OUTPUT"];
  if (path === undefined || path === "") return;
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) throw new Error(`"${name}" is not an output name`);
  if (!/[\r\n]/.test(value)) {
    await appendFile(path, `${name}=${value}\n`);
    return;
  }
  let delimiter = `registry_${randomUUID()}`;
  while (value.includes(delimiter)) delimiter = `registry_${randomUUID()}`;
  await appendFile(path, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
}
