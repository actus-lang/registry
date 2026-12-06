import type { ActionEnvironment } from "./inputs.js";

/**
 * The only variables a build of someone else's package may see. The environment of a job step
 * holds the inputs of the action (`INPUT_*`, among them the GitHub token) and tokens of the runner
 * (`ACTIONS_*`, `GITHUB_TOKEN`); `actus publish` runs the tests of the package, so none of them
 * may reach it.
 */
const KEPT_VARIABLES = ["PATH", "HOME", "USER", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TERM", "CC", "CXX", "CI"] as const;

export function rebuildEnvironment(env: ActionEnvironment): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const name of KEPT_VARIABLES) {
    const value = env[name];
    if (value !== undefined) kept[name] = value;
  }
  return kept;
}
