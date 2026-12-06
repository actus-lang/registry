import { type Finding, finding } from "../finding/index.js";
import { ALLOWED_DIRECTORIES, classifyPath } from "./paths.js";
import type { TreeChanges } from "./changes.js";

/**
 * ADR-0142 [O10]: nothing is deleted, and every added or changed file is a well
 * formed path under `index/`, `owners/`, `accounts/`, `sources/` or `provenance/`.
 */
export function checkChangedPaths(changes: TreeChanges): Finding[] {
  const findings: Finding[] = [];
  for (const path of changes.deleted) {
    findings.push(finding("PATH_DELETED", `${path} is deleted; a publication only adds`, { path }));
  }
  for (const path of [...changes.added, ...changes.modified].sort()) {
    const kind = classifyPath(path);
    if (kind.kind === "outside") {
      const allowed = ALLOWED_DIRECTORIES.join("/, ");
      findings.push(finding("PATH_NOT_ALLOWED", `${path} is outside ${allowed}/`, { path }));
    } else if (kind.kind === "malformed") {
      findings.push(finding("PATH_SHAPE", `${path} is not a valid path under ${kind.directory}/`, { path }));
    }
  }
  return findings;
}
