import { sha256Checksum } from "../bytes/index.js";
import { archiveKey, parseIndexFile, parseRegistryConfig } from "../index/index.js";
import { type FileTree, classifyPath } from "../publication/index.js";
import { ArchiveExistsError, type Store } from "../stores/index.js";

export interface CopyInput {
  /** The index repository: every `index/<owner>/<name>` file names archives. */
  readonly indexTree: FileTree;
  readonly source: Store;
  readonly target: Store;
  /** The bytes of `config.json`, for the `dl` template. */
  readonly config: Uint8Array;
  /** The registry's base URL, when the `dl` template is below it; see `archiveKey`. */
  readonly baseUrl?: string;
}

export interface CopyFailure {
  readonly key: string;
  readonly reason: string;
}

export interface CopyReport {
  /** Archive keys written to the target. */
  readonly copied: readonly string[];
  /** Archive keys the target had already. */
  readonly alreadyPresent: readonly string[];
  readonly failed: readonly CopyFailure[];
}

type Outcome = { readonly kind: "copied" } | { readonly kind: "present" } | { readonly kind: "failed"; readonly reason: string };

async function copyOne(input: CopyInput, key: string, expected: string): Promise<Outcome> {
  if (await input.target.has(key)) return { kind: "present" };
  const bytes = await input.source.get(key);
  if (bytes === undefined) return { kind: "failed", reason: "the source store has no such archive" };
  const actual = sha256Checksum(bytes);
  if (actual !== expected) return { kind: "failed", reason: `the source archive has ${actual}, the index line says ${expected}` };
  try {
    await input.target.putArchive(key, bytes);
    return { kind: "copied" };
  } catch (error) {
    if (error instanceof ArchiveExistsError) return { kind: "present" };
    throw error;
  }
}

/**
 * Copies every archive that the index names and the target lacks (ADR-0142 [O14]). The bytes are
 * checked against the `sha256` of the index line before they are written; an archive that fails
 * the check, or that the source lacks, is reported in `failed` and not written. The run goes on
 * after a failure, so one report shows every problem. An error of a store itself (not a missing
 * or wrong archive) is thrown.
 */
export async function copyArchives(input: CopyInput): Promise<CopyReport> {
  const config = parseRegistryConfig(input.config);
  if (!config.ok) throw new Error(config.message);
  const copied: string[] = [];
  const alreadyPresent: string[] = [];
  const failed: CopyFailure[] = [];
  const indexPaths = [...input.indexTree.keys()].filter((path) => path.startsWith("index/") && classifyPath(path).kind === "registry").sort();
  for (const path of indexPaths) {
    const lines = parseIndexFile(input.indexTree.get(path) ?? new Uint8Array(), path.slice("index/".length));
    if (!lines.ok) {
      failed.push({ key: path, reason: lines.message });
      continue;
    }
    for (const { line } of lines.value) {
      const key = archiveKey(config.value.dl, { owner: line.owner, name: line.packageName, version: line.version }, input.baseUrl);
      const outcome = await copyOne(input, key, line.sha256);
      if (outcome.kind === "copied") copied.push(key);
      else if (outcome.kind === "present") alreadyPresent.push(key);
      else failed.push({ key, reason: outcome.reason });
    }
  }
  return { copied, alreadyPresent, failed };
}
