import { isOwnerName, isPackageName, isVersion } from "../index/index.js";

/** The directories a publication pull request may change (ADR-0142 [O10]). */
export const ALLOWED_DIRECTORIES = ["index", "owners", "accounts", "sources", "provenance"] as const;

export type RegistryPath =
  | { readonly kind: "index"; readonly owner: string; readonly packageName: string }
  | { readonly kind: "owners"; readonly owner: string }
  | { readonly kind: "accounts"; readonly owner: string }
  | { readonly kind: "sources"; readonly owner: string; readonly packageName: string }
  | { readonly kind: "provenance"; readonly owner: string; readonly packageName: string; readonly version: string };

export type PathClass =
  | { readonly kind: "outside" }
  | { readonly kind: "malformed"; readonly directory: string }
  | { readonly kind: "registry"; readonly path: RegistryPath };

const PROVENANCE_SUFFIX = ".json";

function classifyUnder(directory: string, parts: readonly string[]): RegistryPath | undefined {
  const [owner, packageName, file] = parts;
  if (owner === undefined || !isOwnerName(owner)) return undefined;
  if (directory === "owners" && parts.length === 1) return { kind: "owners", owner };
  if (directory === "accounts" && parts.length === 1) return { kind: "accounts", owner };
  if (packageName === undefined || !isPackageName(packageName)) return undefined;
  if (directory === "index" && parts.length === 2) return { kind: "index", owner, packageName };
  if (directory === "sources" && parts.length === 2) return { kind: "sources", owner, packageName };
  if (directory === "provenance" && parts.length === 3 && file?.endsWith(PROVENANCE_SUFFIX)) {
    const version = file.slice(0, -PROVENANCE_SUFFIX.length);
    return isVersion(version) ? { kind: "provenance", owner, packageName, version } : undefined;
  }
  return undefined;
}

/** Says which kind of registry file a path is, or that it is outside the allowed directories or malformed. */
export function classifyPath(path: string): PathClass {
  const [directory, ...parts] = path.split("/");
  const allowed = ALLOWED_DIRECTORIES.find((name) => name === directory);
  if (allowed === undefined || parts.length === 0) return { kind: "outside" };
  const registryPath = classifyUnder(allowed, parts);
  return registryPath === undefined ? { kind: "malformed", directory: allowed } : { kind: "registry", path: registryPath };
}
