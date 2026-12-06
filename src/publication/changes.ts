import { bytesEqual } from "../bytes/index.js";
import type { FileTree } from "./tree.js";

export interface TreeChanges {
  readonly added: readonly string[];
  readonly modified: readonly string[];
  readonly deleted: readonly string[];
}

/** The paths that differ between two trees, each list sorted. */
export function diffTrees(base: FileTree, head: FileTree): TreeChanges {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  for (const [path, content] of head) {
    const before = base.get(path);
    if (before === undefined) added.push(path);
    else if (!bytesEqual(before, content)) modified.push(path);
  }
  for (const path of base.keys()) {
    if (!head.has(path)) deleted.push(path);
  }
  return { added: added.sort(), modified: modified.sort(), deleted: deleted.sort() };
}
