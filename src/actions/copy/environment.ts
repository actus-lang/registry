import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { buildStores, parseStoresConfig, type NamedStore, type StoreConfig } from "../../stores/index.js";
import { type ActionEnvironment, type ActionResult, readInput, requireInput } from "../runtime/index.js";
import { runCopyAction } from "./run.js";

function configOf(configs: readonly StoreConfig[], name: string): StoreConfig {
  const found = configs.find((config) => config.name === name);
  if (found === undefined) throw new Error(`stores.json has no store named "${name}"`);
  return found;
}

/** Builds only the two named stores, so a credential of a third store is not needed. */
function twoStores(configs: readonly StoreConfig[], source: string, target: string, env: ActionEnvironment): NamedStore[] {
  if (source === target) throw new Error("the source and the target are the same store");
  return buildStores([configOf(configs, source), configOf(configs, target)], env, fetch);
}

/** Wires the inputs of the manual `copy` run to `runCopyAction`; the stores come from `stores.json` of the index. */
export async function copyFromEnvironment(env: ActionEnvironment): Promise<ActionResult> {
  const indexDirectory = resolve(requireInput(env, "index"));
  const configs = parseStoresConfig(new Uint8Array(await readFile(join(indexDirectory, "stores.json"))));
  if (!configs.ok) throw new Error(configs.message);
  const [source, target] = twoStores(configs.value, requireInput(env, "source"), requireInput(env, "target"), env);
  if (source === undefined || target === undefined) throw new Error("the stores were not built");
  const baseUrl = readInput(env, "base-url");
  return runCopyAction({ indexDirectory, source, target, ...(baseUrl === undefined ? {} : { baseUrl }) });
}
