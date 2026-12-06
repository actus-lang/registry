import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ArchiveExistsError, type Store } from "./store.js";

const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** A store in a directory of the file system, for tests and local registries. */
export class DirectoryStore implements Store {
  constructor(private readonly root: string) {}

  async putArchive(key: string, bytes: Uint8Array): Promise<void> {
    const path = await this.prepare(key);
    try {
      await writeFile(path, bytes, { flag: "wx" });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") throw new ArchiveExistsError(key);
      throw error;
    }
  }

  async putFile(key: string, bytes: Uint8Array): Promise<void> {
    await writeFile(await this.prepare(key), bytes);
  }

  async has(key: string): Promise<boolean> {
    try {
      return (await stat(this.pathOf(key))).isFile();
    } catch (error) {
      if (isMissingFile(error)) return false;
      throw error;
    }
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    try {
      return new Uint8Array(await readFile(this.pathOf(key)));
    } catch (error) {
      if (isMissingFile(error)) return undefined;
      throw error;
    }
  }

  private async prepare(key: string): Promise<string> {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    return path;
  }

  /** A key may not leave the root: every segment is plain and is not `.` or `..`. */
  private pathOf(key: string): string {
    const segments = key.split("/");
    const plain = segments.every((segment) => SAFE_SEGMENT.test(segment) && segment !== "." && segment !== "..");
    if (!plain) throw new Error(`invalid store key "${key}"`);
    return join(this.root, ...segments);
  }
}
