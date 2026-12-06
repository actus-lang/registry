import { resolve } from "node:path";
import { ProcessRebuilder } from "../../rebuild/index.js";
import { type ActionEnvironment, type ActionResult, readInput, rebuildEnvironment, requireInput, workDirectory } from "../runtime/index.js";
import { runRebuildAction } from "./run.js";

/** Wires the inputs of the `rebuild` job to `runRebuildAction`; the build is made against the index before the push. */
export async function rebuildFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const beforeDirectory = resolve(requireInput(env, "before"));
  const baseUrl = readInput(env, "base-url");
  const rebuilder = new ProcessRebuilder({
    actusBinary: resolve(requireInput(env, "actus")),
    baseIndexDirectory: beforeDirectory,
    workRoot: workDirectory(env),
    environment: rebuildEnvironment(env),
  });
  try {
    return await runRebuildAction({
      beforeDirectory,
      afterDirectory: resolve(requireInput(env, "after")),
      outDirectory: resolve(requireInput(env, "out")),
      rebuilder,
      ...(baseUrl === undefined ? {} : { baseUrl }),
    });
  } finally {
    await rebuilder.dispose();
  }
}
