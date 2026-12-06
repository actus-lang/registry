import { encodeUtf8 } from "../bytes/index.js";

/** The files of a checkout of the index repository: path with `/` separators to bytes. */
export type FileTree = ReadonlyMap<string, Uint8Array>;

/** Builds a tree from text or bytes, for tests and for callers that read a checkout. */
export function treeOf(files: Readonly<Record<string, string | Uint8Array>>): FileTree {
  const entries = Object.entries(files).map(
    ([path, content]): [string, Uint8Array] => [path, typeof content === "string" ? encodeUtf8(content) : content],
  );
  return new Map(entries);
}
