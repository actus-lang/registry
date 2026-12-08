import { type IndexLine, compareVersions, isPreRelease, parseIndexFile } from "../index/index.js";
import { type FileTree, classifyPath } from "../publication/index.js";
import { parseProvenance } from "../source/index.js";

/** One package of `search.json` (ADR-0144 [S3]). */
export interface CatalogPackage {
  readonly name: string;
  /** The description of the line of `version`, as its author wrote it; absent when the line has none. */
  readonly description?: string;
  /** The newest version that is not yanked and not a pre-release, else the newest that is not yanked. */
  readonly version: string;
  /** Every version that is not yanked, oldest first. */
  readonly versions: readonly string[];
  readonly runtime: string;
  readonly effects: readonly string[];
  /** The repository of the newest provenance record; absent when the package has none. */
  readonly repository?: string;
}

export interface Catalog {
  readonly version: 1;
  /** Sorted by `name`. */
  readonly packages: readonly CatalogPackage[];
}

function newestFirst(lines: readonly IndexLine[]): IndexLine[] {
  return [...lines].sort((left, right) => compareVersions(right.version, left.version));
}

/** ADR-0144 [S3]: the newest version that is not yanked and not a pre-release, else the newest that is not yanked. */
function chosenLine(open: readonly IndexLine[]): IndexLine | undefined {
  const newest = newestFirst(open);
  return newest.find((line) => !isPreRelease(line.version)) ?? newest[0];
}

function descriptionOf(line: IndexLine): string | undefined {
  const text = line.fields["description"];
  return typeof text === "string" && text !== "" ? text : undefined;
}

/** The repository of the provenance record of the newest version that has one. */
function repositoryOf(lines: readonly IndexLine[], tree: FileTree): string | undefined {
  for (const line of newestFirst(lines)) {
    const path = `provenance/${line.owner}/${line.packageName}/${line.version}.json`;
    const bytes = tree.get(path);
    if (bytes === undefined) continue;
    const record = parseProvenance(bytes);
    if (!record.ok) throw new Error(`${path}: ${record.message}`);
    return record.value.repository;
  }
  return undefined;
}

function entryOf(lines: readonly IndexLine[], tree: FileTree): CatalogPackage | undefined {
  const open = lines.filter((line) => !line.yanked);
  const chosen = chosenLine(open);
  if (chosen === undefined) return undefined;
  const description = descriptionOf(chosen);
  const repository = repositoryOf(lines, tree);
  return {
    name: chosen.name,
    ...(description === undefined ? {} : { description }),
    version: chosen.version,
    versions: newestFirst(open).reverse().map((line) => line.version),
    runtime: chosen.runtime,
    effects: chosen.effects,
    ...(repository === undefined ? {} : { repository }),
  };
}

/**
 * ADR-0144 [S2], [S3]: the catalog of the index repository, built from `index/` and `provenance/`
 * alone. It reads no archive and runs no package code. A package with no version that is not
 * yanked is absent. It throws when an index file or a provenance record is not valid, which the
 * checks of a pull request make impossible on `main`.
 */
export function buildCatalog(tree: FileTree): Catalog {
  const packages: CatalogPackage[] = [];
  for (const [path, bytes] of tree) {
    const kind = classifyPath(path);
    if (kind.kind !== "registry" || kind.path.kind !== "index") continue;
    const lines = parseIndexFile(bytes, `${kind.path.owner}/${kind.path.packageName}`);
    if (!lines.ok) throw new Error(`${path}: ${lines.message}`);
    const entry = entryOf(lines.value.map((item) => item.line), tree);
    if (entry !== undefined) packages.push(entry);
  }
  packages.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
  return { version: 1, packages };
}

/** The bytes form of the catalog: one compact JSON object, the keys of [S3] in their order, and a newline. */
export function formatCatalog(catalog: Catalog): string {
  const packages = catalog.packages.map((entry) => ({
    name: entry.name,
    ...(entry.description === undefined ? {} : { description: entry.description }),
    version: entry.version,
    versions: entry.versions,
    runtime: entry.runtime,
    effects: entry.effects,
    ...(entry.repository === undefined ? {} : { repository: entry.repository }),
  }));
  return `${JSON.stringify({ version: catalog.version, packages })}\n`;
}
