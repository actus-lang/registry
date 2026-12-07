import { decodeUtf8 } from "../../bytes/index.js";
import { parseIndexFile, parseOwnersFile } from "../../index/index.js";
import { type AccountRecord, parseAccountRecord } from "../../identity/index.js";
import { type SourceRecord, parseSourceRecord } from "../../source/index.js";
import type { IndexRepositoryReader } from "../github-app/client.js";
import { ServiceError } from "../service-error.js";

/** The files of `main` that a publication of one package depends on ([P8]). */
export interface IndexState {
  /** The text of `index/<owner>/<name>`; empty for a new package. */
  readonly indexText: string;
  readonly versions: readonly string[];
  /** The text of `owners/<owner>`; empty for a new owner. */
  readonly ownersText: string;
  readonly ownedNames: readonly string[];
  readonly account: AccountRecord | undefined;
  readonly binding: SourceRecord | undefined;
}

function broken(path: string, message: string): ServiceError {
  return new ServiceError(500, "INDEX_STATE_INVALID", `${path} on main is not valid: ${message}`);
}

async function readText(reader: IndexRepositoryReader, path: string): Promise<{ text: string; bytes: Uint8Array } | undefined> {
  const bytes = await reader.readFile(path);
  if (bytes === undefined) return undefined;
  const text = decodeUtf8(bytes);
  if (text === undefined) throw broken(path, "not valid UTF-8");
  return { text, bytes };
}

async function readIndex(reader: IndexRepositoryReader, owner: string, name: string): Promise<Pick<IndexState, "indexText" | "versions">> {
  const path = `index/${owner}/${name}`;
  const file = await readText(reader, path);
  if (file === undefined) return { indexText: "", versions: [] };
  const lines = parseIndexFile(file.bytes, `${owner}/${name}`);
  if (!lines.ok) throw broken(path, lines.message);
  if (file.text !== "" && !file.text.endsWith("\n")) throw broken(path, "the last line has no newline");
  return { indexText: file.text, versions: lines.value.map((entry) => entry.line.version) };
}

async function readOwners(reader: IndexRepositoryReader, owner: string): Promise<Pick<IndexState, "ownersText" | "ownedNames">> {
  const path = `owners/${owner}`;
  const file = await readText(reader, path);
  if (file === undefined) return { ownersText: "", ownedNames: [] };
  const names = parseOwnersFile(file.bytes);
  if (!names.ok) throw broken(path, names.message);
  if (file.text !== "" && !file.text.endsWith("\n")) throw broken(path, "the last line has no newline");
  return { ownersText: file.text, ownedNames: names.value };
}

/** Reads the index file, names file, account record and source record of the package on `main`. */
export async function readIndexState(reader: IndexRepositoryReader, owner: string, name: string): Promise<IndexState> {
  const index = await readIndex(reader, owner, name);
  const owners = await readOwners(reader, owner);
  const accountBytes = await reader.readFile(`accounts/${owner}`);
  const bindingBytes = await reader.readFile(`sources/${owner}/${name}`);
  const account = accountBytes === undefined ? undefined : parseAccountRecord(accountBytes);
  if (account !== undefined && !account.ok) throw broken(`accounts/${owner}`, account.message);
  const binding = bindingBytes === undefined ? undefined : parseSourceRecord(bindingBytes);
  if (binding !== undefined && !binding.ok) throw broken(`sources/${owner}/${name}`, binding.message);
  if (account === undefined && binding !== undefined) throw broken(`sources/${owner}/${name}`, `there is a binding but no accounts/${owner}`);
  return { ...index, ...owners, account: account?.value, binding: binding?.value };
}
