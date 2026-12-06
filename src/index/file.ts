import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { type IndexLine, parseIndexLine } from "./line.js";

export interface IndexFileLine {
  /** The line number counted from 1, blank lines included (REQ-PKG-0016). */
  readonly lineNumber: number;
  readonly line: IndexLine;
}

/**
 * REQ-PKG-0014, REQ-PKG-0017: one JSON object per line, blank lines skipped, only
 * versions of `packageName`, each version once. Each line keeps its raw text.
 */
export function parseIndexFile(bytes: Uint8Array, packageName: string): Parsed<IndexFileLine[]> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("index file is not valid UTF-8");
  const lines: IndexFileLine[] = [];
  const seenVersions = new Set<string>();
  for (const [position, raw] of text.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const lineNumber = position + 1;
    const line = parseIndexLine(raw);
    if (!line.ok) return refused(`line ${lineNumber}: ${line.message}`);
    if (line.value.name !== packageName) {
      return refused(`line ${lineNumber}: names ${line.value.name}, not ${packageName}`);
    }
    if (seenVersions.has(line.value.version)) {
      return refused(`line ${lineNumber}: version ${line.value.version} appears twice`);
    }
    seenVersions.add(line.value.version);
    lines.push({ lineNumber, line: line.value });
  }
  return parsed(lines);
}
