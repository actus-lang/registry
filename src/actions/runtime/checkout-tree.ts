import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { ALLOWED_DIRECTORIES, type FileTree } from "../../publication/index.js";

/** The registry files of a checkout: `config.json`, `stores.json` and the five registry directories. */
const REGISTRY_FILES = ["config.json", "stores.json"] as const;

/**
 * What a reader takes from a checkout. `registry` is only the registry files, for the jobs that
 * act on a merged index. `everything` is every file but `.git`, for the pull request check: the
 * rule that only registry files change (`PATH_NOT_ALLOWED`) can see a changed workflow or README
 * only when the tree holds it.
 */
export type CheckoutScope = "registry" | "everything";

const GIT_DIRECTORY = ".git";

async function readEntry(directory: string, relative: string, tree: Map<string, Uint8Array>): Promise<void> {
  const path = join(directory, ...relative.split("/"));
  const entry = await lstat(path);
  if (entry.isSymbolicLink()) throw new Error(`${relative} is a symbolic link; the registry does not follow links`);
  if (entry.isFile()) {
    tree.set(relative, new Uint8Array(await readFile(path)));
    return;
  }
  if (!entry.isDirectory()) throw new Error(`${relative} is not a regular file or directory`);
  const names = (await readdir(path)).sort();
  for (const name of names) await readEntry(directory, `${relative}/${name}`, tree);
}

async function present(directory: string, name: string): Promise<boolean> {
  return lstat(join(directory, name)).then(() => true, () => false);
}

/**
 * Reads a checked-out directory into a `FileTree` (paths with `/`, in sorted order). A symbolic
 * link, a socket or any other entry that is not a file or a directory is refused with an error,
 * wherever it is in the scope. A missing registry file or directory is simply not in the tree.
 */
export async function readCheckout(directory: string, scope: CheckoutScope = "registry"): Promise<FileTree> {
  const tree = new Map<string, Uint8Array>();
  const top = scope === "registry" ? [...REGISTRY_FILES, ...ALLOWED_DIRECTORIES] : (await readdir(directory)).filter((name) => name !== GIT_DIRECTORY).sort();
  for (const name of top) {
    if (await present(directory, name)) await readEntry(directory, name, tree);
  }
  return tree;
}
