import { formatAccountRecord } from "../../identity/index.js";
import { formatSourceRecord } from "../../source/index.js";
import type { NewPullRequest, PublicationFile } from "../github-app/client.js";
import type { IndexState } from "./index-state.js";
import type { PublicationRequest } from "./request.js";
import type { Resolved } from "./records.js";
import type { AccountRecord } from "../../identity/index.js";
import type { SourceRecord } from "../../source/index.js";

export interface PublicationPlan {
  readonly request: PublicationRequest;
  readonly state: IndexState;
  readonly account: Resolved<AccountRecord>;
  readonly source: Resolved<SourceRecord>;
  /** The value of the `Publisher:` line of the pull request ([P10]), such as `github:42`. */
  readonly publisher: string;
}

/** The branch of the pull request of a version ([P8], [P10]). */
export function publicationBranch(owner: string, name: string, version: string): string {
  return `publish/${owner}-${name}-${version}`;
}

/**
 * [P10]: the files of the pull request, byte for byte what `verify` accepts: the old index file with
 * the line appended, the old names file with the name appended (when it is new), the provenance
 * record, and on a first publication the account and source records.
 */
export function publicationFiles(plan: PublicationPlan): PublicationFile[] {
  const { request, state, account, source } = plan;
  const { owner, packageName, version } = request.line;
  const files: PublicationFile[] = [
    { path: `index/${owner}/${packageName}`, content: `${state.indexText}${request.lineText}\n` },
  ];
  if (!state.ownedNames.includes(packageName)) {
    files.push({ path: `owners/${owner}`, content: `${state.ownersText}${packageName}\n` });
  }
  files.push({ path: `provenance/${owner}/${packageName}/${version}.json`, content: request.provenanceText });
  if (account.isNew) files.push({ path: `accounts/${owner}`, content: formatAccountRecord(account.record) });
  if (source.isNew) files.push({ path: `sources/${owner}/${packageName}`, content: formatSourceRecord(source.record) });
  return files;
}

/** [P10]: the pull request; its body ends with the line `Publisher: <publisher>`. */
export function publicationPullRequest(plan: PublicationPlan): NewPullRequest {
  const { owner, packageName, version } = plan.request.line;
  return {
    branch: publicationBranch(owner, packageName, version),
    title: `feat: publish ${owner}/${packageName} ${version}`,
    body: `Publication of ${owner}/${packageName} ${version}, sent to the registry service.\n\nPublisher: ${plan.publisher}`,
    files: publicationFiles(plan),
  };
}
