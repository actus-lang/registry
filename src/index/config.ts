import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";

export interface RegistryConfig {
  /** The download template of archives, with `{owner}`, `{name}` and `{version}`. */
  readonly dl: string;
}

/** REQ-PKG-0012, REQ-PKG-0015: `dl` is required; every other field is ignored. */
export function parseRegistryConfig(bytes: Uint8Array): Parsed<RegistryConfig> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("config.json is not valid UTF-8");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("config.json is not JSON");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return refused("config.json must be a JSON object");
  }
  const dl = (json as Record<string, unknown>)["dl"];
  if (typeof dl !== "string") return refused('config.json has no "dl" template');
  const schemeOk = dl.startsWith("https://") || dl.startsWith("file://");
  const placeholdersOk = ["{owner}", "{name}", "{version}"].every((hole) => dl.includes(hole));
  if (!schemeOk || !placeholdersOk) {
    return refused('"dl" must be an https:// or file:// URL with {owner}, {name} and {version}');
  }
  return parsed({ dl });
}
