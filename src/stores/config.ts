import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { DirectoryStore } from "./directory-store.js";
import { S3Store } from "./s3.js";
import type { Store } from "./store.js";

/** One entry of `stores.json` (ADR-0142 [O14]). */
export type StoreConfig =
  | { readonly name: string; readonly kind: "s3"; readonly endpoint: string; readonly bucket: string }
  | { readonly name: string; readonly kind: "directory"; readonly path: string };

export interface NamedStore {
  readonly name: string;
  readonly store: Store;
}

const STORE_NAME = /^[a-z][a-z0-9-]*$/;
type Fields = Record<string, unknown>;

function exactKeys(fields: Fields, keys: readonly string[]): boolean {
  return Object.keys(fields).sort().join(",") === [...keys].sort().join(",");
}

function readEntry(entry: unknown, position: number): Parsed<StoreConfig> {
  const where = `stores[${position}]`;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return refused(`${where} must be an object`);
  const fields = entry as Fields;
  const { name, kind } = fields;
  if (typeof name !== "string" || !STORE_NAME.test(name)) {
    return refused(`${where}.name must be lower case letters, digits and hyphens, starting with a letter`);
  }
  if (kind === "s3" && exactKeys(fields, ["name", "kind", "endpoint", "bucket"])) {
    const { endpoint, bucket } = fields;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return refused(`${where}.endpoint must be an https:// URL`);
    if (typeof bucket !== "string" || bucket === "") return refused(`${where}.bucket must be a bucket name`);
    return parsed({ name, kind, endpoint, bucket });
  }
  if (kind === "directory" && exactKeys(fields, ["name", "kind", "path"])) {
    const { path } = fields;
    return typeof path === "string" && path !== "" ? parsed({ name, kind, path }) : refused(`${where}.path must be a directory path`);
  }
  return refused(`${where} must be {"name","kind":"s3","endpoint","bucket"} or {"name","kind":"directory","path"}`);
}

/** Parses `stores.json`: `{"stores":[...]}` with unique names and at least one store. */
export function parseStoresConfig(bytes: Uint8Array): Parsed<StoreConfig[]> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("stores.json is not valid UTF-8");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("stores.json is not JSON");
  }
  const isObject = typeof json === "object" && json !== null && !Array.isArray(json);
  const list = isObject ? (json as Fields)["stores"] : undefined;
  if (!isObject || !exactKeys(json as Fields, ["stores"]) || !Array.isArray(list) || list.length === 0) {
    return refused('stores.json must be {"stores":[...]} with at least one store');
  }
  const stores: StoreConfig[] = [];
  for (const [position, entry] of (list as unknown[]).entries()) {
    const store = readEntry(entry, position);
    if (!store.ok) return store;
    if (stores.some((other) => other.name === store.value.name)) return refused(`store name "${store.value.name}" appears twice`);
    stores.push(store.value);
  }
  return parsed(stores);
}

/** The variable that holds a credential of store `name`; hyphens of the name become `_`: `r2` gives `REGISTRY_STORE_R2_ACCESS_KEY_ID`. */
export function credentialVariable(name: string, part: "ACCESS_KEY_ID" | "SECRET_ACCESS_KEY"): string {
  return `REGISTRY_STORE_${name.toUpperCase().replaceAll("-", "_")}_${part}`;
}

function requiredVariable(env: Readonly<Record<string, string | undefined>>, variable: string): string {
  const value = env[variable];
  if (value === undefined || value === "") throw new Error(`the environment variable ${variable} is not set`);
  return value;
}

/** Builds the stores of the configuration. An S3 store reads its credentials from `env` and throws naming the missing variable. */
export function buildStores(
  configs: readonly StoreConfig[],
  env: Readonly<Record<string, string | undefined>>,
  fetchFunction: typeof fetch,
): NamedStore[] {
  return configs.map((config): NamedStore => {
    if (config.kind === "directory") return { name: config.name, store: new DirectoryStore(config.path) };
    const store = new S3Store({
      endpoint: config.endpoint,
      bucket: config.bucket,
      accessKeyId: requiredVariable(env, credentialVariable(config.name, "ACCESS_KEY_ID")),
      secretAccessKey: requiredVariable(env, credentialVariable(config.name, "SECRET_ACCESS_KEY")),
      fetch: fetchFunction,
    });
    return { name: config.name, store };
  });
}
