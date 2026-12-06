import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { type RepositoryAddress, parseRepositoryUrl } from "../index/index.js";

/** The record `provenance/<owner>/<name>/<version>.json` (REQ-PKG-0077): where a version was built from. */
export interface Provenance {
  readonly commit: string;
  /** The directory of the package inside the repository; empty at the root. */
  readonly directory: string;
  readonly repository: string;
  readonly tag: string;
}

const COMMIT = /^[0-9a-f]{40}$/;
const DIRECTORY_SEGMENT = /^[A-Za-z0-9._-]+$/;

/** The one accepted byte form: compact JSON, keys `commit`, `directory`, `repository`, `tag`, then a newline. */
export function formatProvenance(provenance: Provenance): string {
  const { commit, directory, repository, tag } = provenance;
  return `${JSON.stringify({ commit, directory, repository, tag })}\n`;
}

/** The tag of a version: `v<version>` at the repository root, else `<directory>/v<version>`. */
export function expectedTag(directory: string, version: string): string {
  return directory === "" ? `v${version}` : `${directory}/v${version}`;
}

function isDirectory(text: string): boolean {
  if (text === "") return true;
  return text.split("/").every((part) => DIRECTORY_SEGMENT.test(part) && part !== "." && part !== "..");
}

function readProvenance(json: unknown): Parsed<Provenance> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json as Record<string, unknown>;
  const keys = Object.keys(fields).sort().join(",");
  if (keys !== "commit,directory,repository,tag") {
    return refused("must have exactly the keys commit, directory, repository and tag");
  }
  const { commit, directory, repository, tag } = fields;
  if ([commit, directory, repository, tag].some((entry) => typeof entry !== "string")) {
    return refused("every value must be a string");
  }
  return parsed({ commit, directory, repository, tag } as Provenance);
}

function checkValues(provenance: Provenance): string | undefined {
  if (!COMMIT.test(provenance.commit)) return "commit must be 40 lower case hex digits";
  if (!isDirectory(provenance.directory)) return `directory "${provenance.directory}" is not a relative path`;
  const address = parseRepositoryUrl(provenance.repository);
  return address.ok ? undefined : address.message;
}

/** Parses a provenance file and refuses any byte form other than `formatProvenance`. */
export function parseProvenance(bytes: Uint8Array): Parsed<Provenance> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("not valid UTF-8");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("not valid JSON");
  }
  const provenance = readProvenance(json);
  if (!provenance.ok) return provenance;
  const problem = checkValues(provenance.value);
  if (problem !== undefined) return refused(problem);
  if (text !== formatProvenance(provenance.value)) {
    return refused("must be one compact JSON line with the keys in alphabetical order, and a newline");
  }
  return provenance;
}

/** The account and repository name of the provenance's repository URL. */
export function repositoryAddress(provenance: Provenance): RepositoryAddress {
  const address = parseRepositoryUrl(provenance.repository);
  if (!address.ok) throw new Error(`provenance repository is not valid: ${address.message}`);
  return address.value;
}
