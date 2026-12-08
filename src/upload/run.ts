import { readFile } from "node:fs/promises";
import { sha256Checksum } from "../bytes/index.js";
import { archiveKey, parseRegistryConfig } from "../index/index.js";
import type { FileTree } from "../publication/index.js";
import { ArchiveExistsError, type NamedStore, type Store } from "../stores/index.js";
import type { PlannedPublication, UploadPlan } from "./plan.js";

export interface UploadInput {
  readonly plan: UploadPlan;
  /** The archive files the rebuild wrote, by archive key (see `archiveKey`). */
  readonly archives: ReadonlyMap<string, string>;
  readonly stores: readonly NamedStore[];
  /** The index repository after the merge: the source of the index and names files. */
  readonly afterTree: FileTree;
  /** The bytes of `config.json` of the index repository. */
  readonly configJson: Uint8Array;
  /** The registry's base URL, when the `dl` template is below it; see `archiveKey`. Absent: the host root. */
  readonly baseUrl?: string;
}

export interface UploadWrite {
  readonly store: string;
  readonly key: string;
  readonly outcome: "written" | "already-present";
}

export interface UploadReport {
  readonly writes: readonly UploadWrite[];
}

interface VerifiedArchive {
  readonly key: string;
  readonly bytes: Uint8Array;
}

async function readArchive(publication: PlannedPublication, key: string, archives: ReadonlyMap<string, string>): Promise<VerifiedArchive> {
  const path = archives.get(key);
  if (path === undefined) throw new Error(`no archive was built for ${publication.owner}/${publication.name} ${publication.version} (key ${key})`);
  const bytes = new Uint8Array(await readFile(path));
  const actual = sha256Checksum(bytes);
  if (actual !== publication.sha256) {
    throw new Error(`the archive for ${publication.owner}/${publication.name} ${publication.version} has ${actual}, the index line says ${publication.sha256}`);
  }
  return { key, bytes };
}

/** An archive that exists already is fine only when its bytes are the ones to write. */
async function putArchiveOnce(store: NamedStore, archive: VerifiedArchive): Promise<UploadWrite> {
  try {
    await store.store.putArchive(archive.key, archive.bytes);
    return { store: store.name, key: archive.key, outcome: "written" };
  } catch (error) {
    if (!(error instanceof ArchiveExistsError)) throw error;
  }
  const stored = await store.store.get(archive.key);
  if (stored === undefined || sha256Checksum(stored) !== sha256Checksum(archive.bytes)) {
    throw new Error(`store ${store.name} holds a different archive under ${archive.key}; an archive is never overwritten`);
  }
  return { store: store.name, key: archive.key, outcome: "already-present" };
}

async function putTreeFile(store: Store, name: string, key: string, bytes: Uint8Array): Promise<UploadWrite> {
  await store.putFile(key, bytes);
  return { store: name, key, outcome: "written" };
}

function filePaths(plan: UploadPlan): string[] {
  const paths = [
    ...plan.publications.flatMap((publication) => [publication.indexPath, publication.ownersPath]),
    ...plan.yanks.map((yank) => yank.indexPath),
  ];
  return [...new Set(paths)].sort();
}

/**
 * Writes what a merged change published (ADR-0142 [O13], [O14]). Every archive is read and its
 * `sha256` checked against its index line before any store is touched. Then, store by store:
 * every archive first (an archive that exists is accepted only with the same bytes), then the
 * index and names files of the plan and `config.json`, so an index never names a missing
 * archive. It throws on the first failure; running it again after a failure is safe.
 *
 * A yank (ADR-0145 [Y4]) has no archive: the plan only names its index file, which is written like
 * the index file of a publication, so the stores answer the new `yanked` value.
 *
 * The archive key is `archiveKey(config.dl, publication, baseUrl)`: the `dl` template with the
 * publication filled in, and its path below the registry's base URL (or the URL's own path), the
 * rule of the compiler's `actus publish --package`.
 */
export async function runUpload(input: UploadInput): Promise<UploadReport> {
  const config = parseRegistryConfig(input.configJson);
  if (!config.ok) throw new Error(config.message);
  const archives: VerifiedArchive[] = [];
  for (const publication of input.plan.publications) {
    const key = archiveKey(config.value.dl, { owner: publication.owner, name: publication.name, version: publication.version }, input.baseUrl);
    archives.push(await readArchive(publication, key, input.archives));
  }
  const files = filePaths(input.plan).map((path) => ({ key: path, bytes: input.afterTree.get(path) }));
  const missing = files.find((file) => file.bytes === undefined);
  if (missing !== undefined) throw new Error(`the merged tree has no ${missing.key}`);
  const writes: UploadWrite[] = [];
  for (const store of input.stores) {
    for (const archive of archives) writes.push(await putArchiveOnce(store, archive));
    for (const file of files) writes.push(await putTreeFile(store.store, store.name, file.key, file.bytes ?? new Uint8Array()));
    writes.push(await putTreeFile(store.store, store.name, "config.json", input.configJson));
  }
  return { writes };
}

