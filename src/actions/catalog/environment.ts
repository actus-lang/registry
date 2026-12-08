import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { buildStores, parseStoresConfig } from "../../stores/index.js";
import { type ActionEnvironment, type ActionResult, requireInput } from "../runtime/index.js";
import { runCatalogAction } from "./run.js";

/** Wires the inputs of the catalog step to `runCatalogAction`; the stores come from `stores.json` of the merged index, as for the upload. */
export async function catalogFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const afterDirectory = resolve(requireInput(env, "after"));
  const configs = parseStoresConfig(new Uint8Array(await readFile(join(afterDirectory, "stores.json"))));
  if (!configs.ok) throw new Error(configs.message);
  return runCatalogAction({ afterDirectory, stores: buildStores(configs.value, env, fetch) });
}
