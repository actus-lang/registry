import { decodeUtf8, startsWithBytes } from "../bytes/index.js";
import { type Finding, finding } from "../finding/index.js";
import { type IndexLine, parseIndexFile, parseIndexLine } from "../index/index.js";

export interface IndexAppend {
  readonly findings: readonly Finding[];
  /** The new line, when the file gained exactly one well formed line. */
  readonly line?: IndexLine;
}

export interface IndexAppendInput {
  readonly path: string;
  readonly owner: string;
  readonly packageName: string;
  /** The file in the base tree; absent for the first version of a package. */
  readonly base: Uint8Array | undefined;
  readonly head: Uint8Array;
}

const NO_BYTES = new Uint8Array(0);

/** The text after the old file, when the old file is an unchanged beginning of the new one. */
function appendedText(input: IndexAppendInput): Finding | string {
  const base = input.base ?? NO_BYTES;
  if (!startsWithBytes(input.head, base)) {
    return finding("INDEX_BASE_CHANGED", `${input.path}: an existing line was changed, removed or reordered`, { path: input.path });
  }
  const text = decodeUtf8(input.head.subarray(base.length));
  if (text === undefined) return finding("INDEX_APPEND_FORM", `${input.path}: the new line is not valid UTF-8`, { path: input.path });
  const baseEndsCleanly = base.length === 0 || base[base.length - 1] === 0x0a;
  if (!baseEndsCleanly) {
    return finding("INDEX_BASE_CHANGED", `${input.path}: the last existing line was extended`, { path: input.path });
  }
  return text;
}

/** The new line text, when the appended text is exactly one non-blank line that ends with a newline. */
function singleLine(path: string, text: string): Finding | string {
  const lines = text.split("\n");
  const unterminated = lines.pop() !== "";
  const [first, ...more] = lines;
  if (unterminated || first === undefined || lines.some((line) => line.trim() === "")) {
    return finding("INDEX_APPEND_FORM", `${path}: the appended line must be one non-blank line that ends with a newline`, { path });
  }
  if (more.length > 0) {
    const message = `${path}: more than one line is appended; one pull request publishes one version`;
    return finding("MULTIPLE_PUBLICATIONS", message, { path });
  }
  return first;
}

function checkNewLine(input: IndexAppendInput, raw: string): IndexAppend {
  const { path, owner, packageName } = input;
  const parsedLine = parseIndexLine(raw);
  if (!parsedLine.ok) {
    return { findings: [finding("INDEX_LINE_INVALID", `${path}: the new line ${parsedLine.message}`, { path })] };
  }
  const line = parsedLine.value;
  const fullName = `${owner}/${packageName}`;
  if (line.name !== fullName) {
    return { findings: [finding("INDEX_NAME_MISMATCH", `${path}: the new line names ${line.name}, not ${fullName}`, { path })] };
  }
  return { findings: [], line };
}

function versionAlreadyPublished(input: IndexAppendInput, version: string): boolean {
  if (input.base === undefined) return false;
  const existing = parseIndexFile(input.base, `${input.owner}/${input.packageName}`);
  return existing.ok && existing.value.some((entry) => entry.line.version === version);
}

/**
 * ADR-0142 [O10], ADR-0139 REQ-PKG-0014, REQ-PKG-0017: the existing lines are byte
 * identical and in order, exactly one line is appended, it names `<owner>/<name>`
 * of the path, and its version is new.
 */
export function checkIndexAppend(input: IndexAppendInput): IndexAppend {
  if (input.base !== undefined && !parseIndexFile(input.base, `${input.owner}/${input.packageName}`).ok) {
    return { findings: [finding("INDEX_BASE_INVALID", `${input.path}: the existing file is not a valid index file`, { path: input.path })] };
  }
  const appended = appendedText(input);
  if (typeof appended !== "string") return { findings: [appended] };
  const raw = singleLine(input.path, appended);
  if (typeof raw !== "string") return { findings: [raw] };
  const checked = checkNewLine(input, raw);
  if (checked.line === undefined) return checked;
  if (versionAlreadyPublished(input, checked.line.version)) {
    const message = `${input.path}: version ${checked.line.version} is already published`;
    return { findings: [finding("INDEX_VERSION_EXISTS", message, { path: input.path })] };
  }
  return checked;
}
