import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type ActionEnvironment, readInput } from "./inputs.js";

/** The `work-dir` input, or `registry-work` below `RUNNER_TEMP` (the system temporary directory outside a runner). */
export function workDirectory(env: ActionEnvironment): string {
  const given = readInput(env, "work-dir");
  return resolve(given ?? join(env["RUNNER_TEMP"] ?? tmpdir(), "registry-work"));
}
