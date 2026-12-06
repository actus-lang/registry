import { bytesEqual, encodeUtf8 } from "../bytes/index.js";
import { type Finding, finding, parsed } from "../finding/index.js";
import { parseOwnersFile } from "../index/index.js";

export interface OwnersAppendInput {
  readonly path: string;
  readonly packageName: string;
  /** The names file in the base tree; absent for the first package of an owner. */
  readonly base: Uint8Array | undefined;
  /** The names file in the head tree; absent when the pull request has none. */
  readonly head: Uint8Array | undefined;
}

function expectedHead(base: Uint8Array | undefined, packageName: string, alreadyListed: boolean): Uint8Array {
  const baseBytes = base ?? new Uint8Array(0);
  if (alreadyListed) return baseBytes;
  const appended = encodeUtf8(`${packageName}\n`);
  const combined = new Uint8Array(baseBytes.length + appended.length);
  combined.set(baseBytes);
  combined.set(appended, baseBytes.length);
  return combined;
}

/**
 * ADR-0139 REQ-PKG-0054, ADR-0142 [O10]: the names already listed stay as they are, the
 * package name is appended at most once (not at all when it is listed), and is present.
 */
export function checkOwnersAppend(input: OwnersAppendInput): Finding[] {
  const { path, packageName, base, head } = input;
  if (head === undefined) {
    return [finding("OWNERS_NAME_MISSING", `${path} does not list ${packageName}`, { path })];
  }
  const names = parseOwnersFile(head);
  if (!names.ok) return [finding("OWNERS_INVALID", `${path}: ${names.message}`, { path })];
  if (!names.value.includes(packageName)) {
    return [finding("OWNERS_NAME_MISSING", `${path} does not list ${packageName}`, { path })];
  }
  const baseNames = base === undefined ? parsed<string[]>([]) : parseOwnersFile(base);
  if (!baseNames.ok) {
    return [finding("OWNERS_INVALID", `${path}: the existing file is invalid: ${baseNames.message}`, { path })];
  }
  const listed = baseNames.value.includes(packageName);
  if (!bytesEqual(head, expectedHead(base, packageName, listed))) {
    const rule = listed ? "unchanged, because the name is already listed" : `the old file with ${packageName} appended once`;
    return [finding("OWNERS_CHANGED", `${path} must be ${rule}`, { path })];
  }
  return [];
}
