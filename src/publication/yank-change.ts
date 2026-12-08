import { decodeUtf8 } from "../bytes/index.js";
import { type Finding, finding } from "../finding/index.js";
import { type AccountRecord, parseAccountRecord } from "../identity/index.js";
import { type IndexLine, changesYanked, differsOnlyInYanked, parseIndexLine } from "../index/index.js";
import type { TreeChanges } from "./changes.js";
import { classifyPath } from "./paths.js";
import type { FileTree } from "./tree.js";

/** The one version a pull request yanks or takes back, once every rule of the trees has passed. */
export interface YankChange {
  readonly owner: string;
  readonly packageName: string;
  readonly version: string;
  /** The value of `yanked` after the pull request. */
  readonly yanked: boolean;
  /** The owner's account record in the base tree: the account that may yank. */
  readonly account: AccountRecord;
}

/** The result of looking at a pull request that changes `yanked` ([Y3]). */
export interface YankInspection {
  readonly findings: readonly Finding[];
  /** Present only when there are no findings. */
  readonly yank?: YankChange;
}

function linesOf(bytes: Uint8Array | undefined): string[] | undefined {
  if (bytes === undefined) return undefined;
  return decodeUtf8(bytes)?.split("\n");
}

/** The positions at which two lists of lines differ; the lists are compared up to the shorter one. */
function differingPositions(before: readonly string[], after: readonly string[]): number[] {
  const length = Math.min(before.length, after.length);
  return Array.from({ length }, (_unused, position) => position).filter((position) => before[position] !== after[position]);
}

/**
 * The index file paths of the pull request in which an existing line changes `yanked` and the file
 * keeps its number of lines. A file that also gains or loses a line is not a yank: it is a
 * publication that changed an existing line, which `INDEX_BASE_CHANGED` refuses.
 */
function yankPaths(base: FileTree, head: FileTree, changes: TreeChanges): string[] {
  return changes.modified.filter((path) => {
    if (classifyPath(path).kind !== "registry" || !path.startsWith("index/")) return false;
    const before = linesOf(base.get(path)) ?? [];
    const after = linesOf(head.get(path)) ?? [];
    if (before.length !== after.length) return false;
    return differingPositions(before, after).some((position) => changesYanked(before[position] ?? "", after[position] ?? ""));
  });
}

/** Whether the pull request changes `yanked` of an existing index line: the mark of the kind `yank` ([Y3]). */
export function isYankPullRequest(base: FileTree, head: FileTree, changes: TreeChanges): boolean {
  return yankPaths(base, head, changes).length > 0;
}

function notAlone(message: string, path: string): Finding {
  return finding("YANK_NOT_ALONE", message, { path });
}

/** The files other than the one index file that the pull request changes: a yank carries none. */
function otherChanges(changes: TreeChanges, indexPath: string): Finding[] {
  const all = [...changes.added, ...changes.modified, ...changes.deleted].filter((path) => path !== indexPath);
  return all.sort().map((path) => notAlone(`${path} is changed together with the yank of ${indexPath}; a yank changes one line and nothing else`, path));
}

function checkLines(path: string, before: readonly string[], after: readonly string[]): Finding[] {
  const positions = differingPositions(before, after);
  if (positions.length !== 1) return [notAlone(`${path}: ${positions.length} lines change; a yank changes one line`, path)];
  const [position = 0] = positions;
  if (!differsOnlyInYanked(before[position] ?? "", after[position] ?? "")) {
    return [notAlone(`${path}: line ${position + 1} changes more than yanked`, path)];
  }
  return [];
}

function readAccount(base: FileTree, owner: string): { findings: Finding[]; account?: AccountRecord } {
  const path = `accounts/${owner}`;
  const bytes = base.get(path);
  if (bytes === undefined) return { findings: [finding("ACCOUNT_RECORD_MISSING", `${path} does not exist; only the owner account may yank`, { path })] };
  const record = parseAccountRecord(bytes);
  if (!record.ok) return { findings: [finding("ACCOUNT_RECORD_INVALID", `${path} ${record.message}`, { path })] };
  return { findings: [], account: record.value };
}

/**
 * ADR-0145 [Y3]: the rules of the trees for a yank. The pull request changes exactly one line of
 * exactly one file `index/<owner>/<name>`, and the line is equal before and after in every key
 * except `yanked`. A pull request that changes `yanked` together with anything else is refused
 * with `YANK_NOT_ALONE`. It reads no network and builds nothing.
 */
export function inspectYank(base: FileTree, head: FileTree, changes: TreeChanges): YankInspection {
  const paths = yankPaths(base, head, changes);
  const [indexPath = ""] = paths;
  const [, owner = "", packageName = ""] = indexPath.split("/");
  const before = linesOf(base.get(indexPath)) ?? [];
  const after = linesOf(head.get(indexPath)) ?? [];
  const findings: Finding[] = [...otherChanges(changes, indexPath), ...checkLines(indexPath, before, after)];
  if (paths.length > 1) findings.push(notAlone(`${paths.length} index files change yanked; a yank changes one file`, indexPath));
  const changed = after[differingPositions(before, after)[0] ?? 0] ?? "";
  const line = parseIndexLine(changed);
  if (findings.length === 0 && !line.ok) findings.push(finding("INDEX_LINE_INVALID", `${indexPath}: the changed line ${line.message}`, { path: indexPath }));
  const account = readAccount(base, owner);
  findings.push(...account.findings);
  if (findings.length > 0 || !line.ok || account.account === undefined) return { findings };
  return yankOf(line.value, owner, packageName, indexPath, account.account);
}

function yankOf(line: IndexLine, owner: string, packageName: string, indexPath: string, account: AccountRecord): YankInspection {
  if (line.name !== `${owner}/${packageName}`) {
    return { findings: [finding("INDEX_NAME_MISMATCH", `${indexPath}: the changed line names ${line.name}, not ${owner}/${packageName}`, { path: indexPath })] };
  }
  return { findings: [], yank: { owner, packageName, version: line.version, yanked: line.yanked, account } };
}
