import { startsWithBytes } from "../bytes/index.js";
import { type IndexLine, differsOnlyInYanked, parseIndexFile } from "../index/index.js";
import { type FileTree, classifyPath, diffTrees } from "../publication/index.js";

/** One version that the merged change published (ADR-0142 [O13]). */
export interface PlannedPublication {
  readonly owner: string;
  readonly name: string;
  readonly version: string;
  readonly sha256: string;
  readonly line: IndexLine;
  readonly indexPath: string;
  readonly ownersPath: string;
  readonly provenancePath: string;
}

/** One index file whose merged change only set or cleared `yanked` on one line (ADR-0145 [Y4]). */
export interface PlannedYank {
  readonly owner: string;
  readonly name: string;
  readonly version: string;
  /** The value of `yanked` after the merge. */
  readonly yanked: boolean;
  readonly indexPath: string;
}

export interface UploadPlan {
  /** In the order of the index files by path, then of the lines in each file. */
  readonly publications: readonly PlannedPublication[];
  /**
   * The index files of a yank, by path. A yank publishes no version, so it has no archive to
   * upload: only the changed index file goes to the stores ([Y4]).
   */
  readonly yanks: readonly PlannedYank[];
}

function linesOf(tree: FileTree, path: string): readonly { line: IndexLine }[] {
  const bytes = tree.get(path);
  if (bytes === undefined) return [];
  const parsed = parseIndexFile(bytes, path.slice("index/".length));
  if (!parsed.ok) throw new Error(`${path}: ${parsed.message}`);
  return parsed.value;
}

function requirePath(tree: FileTree, path: string, what: string): void {
  if (!tree.has(path)) throw new Error(`the merged tree has no ${what} at ${path}`);
}

/** [Y4]: the yank the merged change made to an existing index file, when that is all it did. */
function yankOf(before: FileTree, after: FileTree, path: string): PlannedYank | undefined {
  const old = linesOf(before, path);
  const current = linesOf(after, path);
  if (old.length === 0 || old.length !== current.length) return undefined;
  const changed = current.filter((entry, position) => entry.line.raw !== old[position]?.line.raw);
  const [only, ...rest] = changed;
  const previous = only === undefined ? undefined : old[current.indexOf(only)];
  if (only === undefined || rest.length > 0 || previous === undefined) return undefined;
  if (!differsOnlyInYanked(previous.line.raw, only.line.raw)) return undefined;
  const { owner, packageName, version, yanked } = only.line;
  return { owner, name: packageName, version, yanked, indexPath: path };
}

function newLines(before: FileTree, after: FileTree, path: string): IndexLine[] {
  const old = before.get(path);
  const current = after.get(path) ?? new Uint8Array();
  if (old !== undefined && !(current.length > old.length && startsWithBytes(current, old))) {
    throw new Error(`${path} was not changed by appending: the upload only follows appended index lines`);
  }
  const oldLines = linesOf(before, path);
  const lines = linesOf(after, path);
  return lines.slice(oldLines.length).map((entry) => entry.line);
}

/**
 * The publications added between two trees of the index repository: the new lines of every index
 * file that grew. It throws when a registry file was deleted, an index file was changed other than
 * by appending lines or by setting `yanked` on one line, a provenance file was changed, or a new
 * line lacks its names file or provenance file; none of that can pass the checks of a pull
 * request, so it fails loudly. A change that only sets `yanked` on one line is a yank: no
 * publication, no archive.
 */
export function planUpload(beforeTree: FileTree, afterTree: FileTree): UploadPlan {
  const changes = diffTrees(beforeTree, afterTree);
  const deleted = changes.deleted.find((path) => classifyPath(path).kind === "registry");
  if (deleted !== undefined) throw new Error(`${deleted} was deleted: the registry only appends`);
  const provenanceChanged = changes.modified.find((path) => path.startsWith("provenance/"));
  if (provenanceChanged !== undefined) throw new Error(`${provenanceChanged} was modified: provenance is written once`);
  const indexPaths = [...changes.added, ...changes.modified].filter((path) => classifyPath(path).kind === "registry" && path.startsWith("index/")).sort();
  const publications: PlannedPublication[] = [];
  const yanks: PlannedYank[] = [];
  for (const indexPath of indexPaths) {
    const yank = changes.modified.includes(indexPath) ? yankOf(beforeTree, afterTree, indexPath) : undefined;
    if (yank !== undefined) {
      yanks.push(yank);
      continue;
    }
    for (const line of newLines(beforeTree, afterTree, indexPath)) {
      const ownersPath = `owners/${line.owner}`;
      const provenancePath = `provenance/${line.owner}/${line.packageName}/${line.version}.json`;
      requirePath(afterTree, ownersPath, "names file");
      requirePath(afterTree, provenancePath, "provenance file");
      publications.push({ owner: line.owner, name: line.packageName, version: line.version, sha256: line.sha256, line, indexPath, ownersPath, provenancePath });
    }
  }
  return { publications, yanks };
}
