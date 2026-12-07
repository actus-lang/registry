import { type Finding, finding } from "../finding/index.js";
import type { GitHubDirectory } from "../github/index.js";
import type { SourceRecord } from "../source/index.js";
import type { AccountRecord } from "./account-record.js";
import { checkOwnerAccount } from "./decision.js";

export interface WorkflowPublisherInput {
  readonly owner: string;
  /** The record of `accounts/<owner>`: the one in the base tree, or the one the pull request adds. */
  readonly record: AccountRecord;
  /** The record of `sources/<owner>/<name>`: the existing binding, or the one the pull request adds. */
  readonly binding: SourceRecord;
  /** The repository id of `Publisher: github-workflow:<id>`. */
  readonly repositoryId: number;
  readonly github: GitHubDirectory;
}

/**
 * ADR-0143 [P12]: a workflow publisher is accepted when the owner name still belongs to the
 * account of the record and the repository of the workflow is the source binding. That the
 * repository belongs to the owner's account is checked with the binding by the source check
 * (`REPOSITORY_OWNER_MISMATCH`). The `publishers` list of an organisation does not apply.
 */
export async function checkWorkflowPublisher(input: WorkflowPublisherInput): Promise<Finding[]> {
  const findings = await checkOwnerAccount({ owner: input.owner, record: input.record, authorId: 0, github: input.github });
  if (input.repositoryId !== input.binding.repositoryId) {
    const message = `the workflow repository ${input.repositoryId} is not the repository ${input.binding.repositoryId} that sources/${input.owner} binds`;
    findings.push(finding("WORKFLOW_REPOSITORY_MISMATCH", message, { path: `accounts/${input.owner}` }));
  }
  return findings;
}
