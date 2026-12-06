import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FileTree } from "../../src/publication/index.js";

/** A temporary directory per test; `remove` deletes it. */
export class TemporaryRoot {
  path = "";

  async create(): Promise<void> {
    this.path = await mkdtemp(join(tmpdir(), "registry-action-"));
  }

  async remove(): Promise<void> {
    await rm(this.path, { recursive: true, force: true });
  }

  /** `<root>/<name>`. */
  at(...names: string[]): string {
    return join(this.path, ...names);
  }
}

/** Writes the files of a tree below `directory`, making the directories. */
export async function writeTree(directory: string, tree: FileTree | Readonly<Record<string, string>>): Promise<string> {
  const entries: [string, string | Uint8Array][] = Symbol.iterator in tree ? [...tree] : Object.entries(tree);
  await mkdir(directory, { recursive: true });
  for (const [path, content] of entries) {
    const target = join(directory, ...path.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  return directory;
}
