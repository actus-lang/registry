import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { isPackageName } from "./syntax.js";

/** REQ-PKG-0054: `owners/<owner>` lists package names, one per line, each once. Blank lines are skipped. */
export function parseOwnersFile(bytes: Uint8Array): Parsed<string[]> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("names file is not valid UTF-8");
  const names: string[] = [];
  for (const [position, line] of text.split("\n").entries()) {
    if (line === "") continue;
    if (!isPackageName(line)) return refused(`line ${position + 1}: "${line}" is not a package name`);
    if (names.includes(line)) return refused(`line ${position + 1}: "${line}" appears twice`);
    names.push(line);
  }
  return parsed(names);
}
