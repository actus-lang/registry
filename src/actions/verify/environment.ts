import { resolve } from "node:path";
import { HttpGitHubDirectory } from "../../github/index.js";
import { ProcessRebuilder } from "../../rebuild/index.js";
import { type ActionEnvironment, type ActionResult, readInput, rebuildEnvironment, requireInput, workDirectory } from "../runtime/index.js";
import { resolveAuthorId } from "./author.js";
import { runVerifyAction } from "./run.js";

/** Wires the inputs and the event of a `pull_request` or `merge_group` run to `runVerifyAction`. */
export async function verifyFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const baseDirectory = resolve(requireInput(env, "base"));
  const token = readInput(env, "github-token");
  const rebuilder = new ProcessRebuilder({
    actusBinary: resolve(requireInput(env, "actus")),
    baseIndexDirectory: baseDirectory,
    workRoot: workDirectory(env),
    environment: rebuildEnvironment(env),
  });
  try {
    return await runVerifyAction({
      baseDirectory,
      headDirectory: resolve(requireInput(env, "head")),
      authorId: await resolveAuthorId(env, fetch, token),
      github: new HttpGitHubDirectory({ fetch, ...(token === undefined ? {} : { token }) }),
      rebuilder,
    });
  } finally {
    await rebuilder.dispose();
  }
}
