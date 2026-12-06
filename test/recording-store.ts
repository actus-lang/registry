import type { Store } from "../src/stores/index.js";

/** A `Store` that records every write as `<kind> <key>` and passes it on to another store. */
export class RecordingStore implements Store {
  readonly writes: string[] = [];

  constructor(private readonly inner: Store) {}

  async putArchive(key: string, bytes: Uint8Array): Promise<void> {
    this.writes.push(`archive ${key}`);
    await this.inner.putArchive(key, bytes);
  }

  async putFile(key: string, bytes: Uint8Array): Promise<void> {
    this.writes.push(`file ${key}`);
    await this.inner.putFile(key, bytes);
  }

  has(key: string): Promise<boolean> {
    return this.inner.has(key);
  }

  get(key: string): Promise<Uint8Array | undefined> {
    return this.inner.get(key);
  }
}
