import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { buildStores, parseStoresConfig } from "../../stores/index.js";
import { type ActionEnvironment, type ActionResult, readInput, requireInput } from "../runtime/index.js";
import { runUploadAction } from "./run.js";

/**
 * Wires the inputs of the `upload` job to `runUploadAction`. The stores come from `stores.json` of
 * the merged index and the credentials in the process environment (`buildStores`).
 */
export async function uploadFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const afterDirectory = resolve(requireInput(env, "after"));
  const configs = parseStoresConfig(new Uint8Array(await readFile(join(afterDirectory, "stores.json"))));
  if (!configs.ok) throw new Error(configs.message);
  const baseUrl = readInput(env, "base-url");
  return runUploadAction({
    beforeDirectory: resolve(requireInput(env, "before")),
    afterDirectory,
    archivesDirectory: resolve(requireInput(env, "archives")),
    stores: buildStores(configs.value, env, fetch),
    ...(baseUrl === undefined ? {} : { baseUrl }),
  });
}
