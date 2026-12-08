import { type Finding, finding } from "../finding/index.js";
import { type AccountRecord, parseAccountRecord } from "../identity/index.js";
import type { IndexLine } from "../index/index.js";
import { type Provenance, type SourceRecord, parseSourceRecord } from "../source/index.js";
import { type TreeChanges, diffTrees } from "./changes.js";
import { checkChangedPaths } from "./changed-paths.js";
import { checkIndexAppend } from "./index-append.js";
import { checkOwnersAppend } from "./owners-append.js";
import { classifyPath } from "./paths.js";
import { checkProvenanceFile } from "./provenance-file.js";
import { type YankChange, inspectYank, isYankPullRequest } from "./yank-change.js";
import { checkRecordFile } from "./record-file.js";
import type { FileTree } from "./tree.js";

/** The one version a pull request publishes, once every rule of the trees has passed. */
export interface Publication {
  readonly owner: string;
  readonly packageName: string;
  readonly version: string;
  readonly indexLine: IndexLine;
  readonly provenance: Provenance;
  readonly account: AccountRecord;
  readonly accountIsNew: boolean;
  readonly binding: SourceRecord;
  readonly bindingIsNew: boolean;
}

/**
 * What a pull request is, by the paths it changes: a `publication` changes at least one path
 * under the record directories; a `maintenance` change touches none of them; a `yank` changes the
 * `yanked` value of an existing index line (ADR-0145 [Y3]).
 */
export type PullRequestKind = "publication" | "maintenance" | "yank";

export interface Inspection {
  readonly kind: PullRequestKind;
  /** Findings in a fixed order: paths, publication count, index file, then the files of the publication. */
  readonly findings: readonly Finding[];
  /** Present only when there are no findings. */
  readonly publication?: Publication;
  /** Present only for the kind `yank`, when there are no findings. */
  readonly yank?: YankChange;
}

function touchedIndexFiles(changes: TreeChanges): string[] {
  const touched = [...changes.added, ...changes.modified].sort();
  return touched.filter((path) => classifyPath(path).kind === "registry" && path.startsWith("index/"));
}

/** Files of the publication that the pull request may add or change. */
function relatedPaths(line: IndexLine) {
  const { owner, packageName, version } = line;
  return {
    index: `index/${owner}/${packageName}`,
    owners: `owners/${owner}`,
    account: `accounts/${owner}`,
    source: `sources/${owner}/${packageName}`,
    provenance: `provenance/${owner}/${packageName}/${version}.json`,
  };
}

function checkUnrelated(changes: TreeChanges, line: IndexLine): Finding[] {
  const related = Object.values(relatedPaths(line));
  return [...changes.added, ...changes.modified]
    .filter((path) => classifyPath(path).kind === "registry" && !related.includes(path))
    .sort()
    .map((path) => finding("UNRELATED_CHANGE", `${path} is not part of the publication of ${line.name} ${line.version}`, { path }));
}

function checkPublicationFiles(base: FileTree, head: FileTree, line: IndexLine): Omit<Inspection, "kind"> {
  const { owner, packageName, version } = line;
  const { owners: ownersPath, account: accountPath, source: sourcePath, provenance: provenancePath } = relatedPaths(line);
  const owners = checkOwnersAppend({ path: ownersPath, packageName, base: base.get(ownersPath), head: head.get(ownersPath) });
  const provenance = checkProvenanceFile({ path: provenancePath, version, base: base.get(provenancePath), head: head.get(provenancePath) });
  const account = checkRecordFile({
    path: accountPath,
    base: base.get(accountPath),
    head: head.get(accountPath),
    parse: parseAccountRecord,
    codes: { missing: "ACCOUNT_RECORD_MISSING", changed: "ACCOUNT_RECORD_CHANGED", invalid: "ACCOUNT_RECORD_INVALID" },
  });
  const source = checkRecordFile({
    path: sourcePath,
    base: base.get(sourcePath),
    head: head.get(sourcePath),
    parse: parseSourceRecord,
    codes: { missing: "SOURCE_RECORD_MISSING", changed: "SOURCE_RECORD_CHANGED", invalid: "SOURCE_RECORD_INVALID" },
  });
  const findings = [...owners, ...provenance.findings, ...account.findings, ...source.findings];
  if (findings.length > 0 || !provenance.provenance || !account.record || !source.record) return { findings };
  const publication: Publication = {
    owner,
    packageName,
    version,
    indexLine: line,
    provenance: provenance.provenance,
    account: account.record,
    accountIsNew: account.isNew,
    binding: source.record,
    bindingIsNew: source.isNew,
  };
  return { findings, publication };
}

function changesRecords(changes: TreeChanges): boolean {
  return [...changes.added, ...changes.modified, ...changes.deleted].some((path) => classifyPath(path).kind !== "outside");
}

/**
 * Every rule that needs only the two trees (ADR-0142 [O6], [O8], [O9], [O10]; one
 * publication per pull request). It reads no network.
 */
export function inspectPublication(base: FileTree, head: FileTree): Inspection {
  const changes = diffTrees(base, head);
  if (!changesRecords(changes)) return { kind: "maintenance", findings: [] };
  if (isYankPullRequest(base, head, changes)) return { kind: "yank", ...inspectYank(base, head, changes) };
  const findings = checkChangedPaths(changes);
  const indexFiles = touchedIndexFiles(changes);
  if (indexFiles.length !== 1) {
    const code = indexFiles.length === 0 ? "NO_PUBLICATION" : "MULTIPLE_PUBLICATIONS";
    const message = `a pull request publishes exactly one version; this one changes ${indexFiles.length} index files`;
    return { kind: "publication", findings: [...findings, finding(code, message)] };
  }
  const [indexPath = ""] = indexFiles;
  const [, owner = "", packageName = ""] = indexPath.split("/");
  const append = checkIndexAppend({ path: indexPath, owner, packageName, base: base.get(indexPath), head: head.get(indexPath) ?? new Uint8Array(0) });
  const afterIndex = [...findings, ...append.findings];
  if (append.line === undefined) return { kind: "publication", findings: afterIndex };
  const unrelated = checkUnrelated(changes, append.line);
  const files = checkPublicationFiles(base, head, append.line);
  const all = [...afterIndex, ...unrelated, ...files.findings];
  return all.length === 0 && files.publication ? { kind: "publication", findings: all, publication: files.publication } : { kind: "publication", findings: all };
}
