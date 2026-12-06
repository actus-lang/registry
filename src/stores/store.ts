/** A store refused to write an archive because one already exists under the key. */
export class ArchiveExistsError extends Error {
  constructor(readonly key: string) {
    super(`archive ${key} already exists and is never overwritten`);
    this.name = "ArchiveExistsError";
  }
}

/**
 * Where the registry puts its files (ADR-0142 [O13], [O14]). A key is a `/` separated
 * path such as `work/wire/1.0.0.tar` or `index/work/wire`.
 */
export interface Store {
  /** Writes an archive. It throws `ArchiveExistsError` when the key exists: an archive is never overwritten. */
  putArchive(key: string, bytes: Uint8Array): Promise<void>;
  /** Writes an index, names or config file. An existing file is replaced. */
  putFile(key: string, bytes: Uint8Array): Promise<void>;
  has(key: string): Promise<boolean>;
  /** The bytes under the key, or `undefined` when there is none. */
  get(key: string): Promise<Uint8Array | undefined>;
}
