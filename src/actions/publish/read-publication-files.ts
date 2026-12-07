import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeUtf8 } from "../../bytes/index.js";
import { parseIndexLine } from "../../index/index.js";

export interface PublicationFiles {
  readonly indexLine: string;
  readonly provenance: string;
  readonly version: string;
}

async function readText(path: string): Promise<string> {
  const text = decodeUtf8(new Uint8Array(await readFile(path)));
  if (text === undefined) throw new Error(`${path} is not valid UTF-8`);
  return text;
}

/**
 * What `actus publish --package <owner>/<name> --out <directory>` wrote: the last line of
 * `index/<owner>/<name>` (the version just built) and the provenance record of that version
 * (ADR-0143 [P2]). The line is parsed so the action sends nothing the service would call malformed.
 */
export async function readPublicationFiles(directory: string, owner: string, name: string): Promise<PublicationFiles> {
  const indexText = await readText(join(directory, "index", owner, name));
  const indexLine = indexText.split("\n").filter((line) => line.trim() !== "").at(-1);
  if (indexLine === undefined) throw new Error(`actus publish wrote an empty index file for ${owner}/${name}`);
  const line = parseIndexLine(indexLine);
  if (!line.ok) throw new Error(`actus publish wrote an index line that does not parse: ${line.message}`);
  const provenance = await readText(join(directory, "provenance", owner, name, `${line.value.version}.json`));
  return { indexLine, provenance, version: line.value.version };
}
