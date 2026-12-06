import { type Finding, finding } from "../finding/index.js";
import type { GitHubDirectory } from "../github/index.js";
import type { AccountRecord } from "../identity/index.js";
import { type Provenance, repositoryAddress } from "./provenance.js";
import type { SourceRecord } from "./source-record.js";

export interface SourceInput {
  readonly owner: string;
  readonly packageName: string;
  readonly version: string;
  /** The account record of the owner. */
  readonly account: AccountRecord;
  /** The record of `sources/<owner>/<name>`: the existing binding, or the one the pull request adds. */
  readonly binding: SourceRecord;
  readonly provenance: Provenance;
  readonly github: GitHubDirectory;
}

/** [O8]: the repository belongs to the owner's account and is the bound repository. */
async function checkRepository(input: SourceInput): Promise<Finding[]> {
  const { owner, packageName, account, binding, provenance, github } = input;
  const { account: repositoryAccount, repository } = repositoryAddress(provenance);
  const found = await github.findRepository(repositoryAccount, repository);
  const bindingPath = `sources/${owner}/${packageName}`;
  if (found === undefined) {
    return [finding("REPOSITORY_NOT_FOUND", `GitHub has no repository ${repositoryAccount}/${repository}`, { path: bindingPath })];
  }
  const findings: Finding[] = [];
  if (found.ownerId !== account.id) {
    const message = `${repositoryAccount}/${repository} belongs to account ${found.ownerId}, not to ${owner} (account ${account.id})`;
    findings.push(finding("REPOSITORY_OWNER_MISMATCH", message, { path: bindingPath }));
  }
  if (found.id !== binding.repositoryId) {
    const message = `${repositoryAccount}/${repository} is repository ${found.id}, but ${bindingPath} binds repository ${binding.repositoryId}`;
    findings.push(finding("SOURCE_BINDING_MISMATCH", message, { path: bindingPath }));
  }
  return findings;
}

/** [O9]: the tag exists and names the recorded commit. The commit, not the tag, is trusted. */
async function checkTag(input: SourceInput): Promise<Finding[]> {
  const { provenance, github, owner, packageName, version } = input;
  const { account, repository } = repositoryAddress(provenance);
  const commit = await github.resolveTag(account, repository, provenance.tag);
  const path = `provenance/${owner}/${packageName}/${version}.json`;
  if (commit === undefined) {
    return [finding("TAG_NOT_FOUND", `tag ${provenance.tag} does not exist in ${account}/${repository}`, { path })];
  }
  if (commit !== provenance.commit) {
    const message = `tag ${provenance.tag} names commit ${commit}, not the recorded ${provenance.commit}: the tag was moved`;
    return [finding("TAG_MOVED", message, { path })];
  }
  return [];
}

/** ADR-0142 [O8], [O9]: the package is bound to its repository and the recorded commit is the tag's commit. */
export async function checkSource(input: SourceInput): Promise<Finding[]> {
  return [...(await checkRepository(input)), ...(await checkTag(input))];
}
