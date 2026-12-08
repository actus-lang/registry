import { type Finding, finding } from "../finding/index.js";
import type { GitHubDirectory } from "../github/index.js";
import type { AccountRecord } from "./account-record.js";

export interface IdentityInput {
  readonly owner: string;
  /** The record of `accounts/<owner>`: the one in the base tree, or the one the pull request adds. */
  readonly record: AccountRecord;
  /** The numeric GitHub id of the author of the pull request. */
  readonly authorId: number;
  readonly github: GitHubDirectory;
}

/** [O6]: the name still belongs to the account the record names. */
export async function checkOwnerAccount(input: IdentityInput): Promise<Finding[]> {
  const { owner, record, github } = input;
  const current = await github.findAccount(owner);
  if (current === undefined) {
    return [finding("ACCOUNT_NOT_FOUND", `GitHub has no account named ${owner}`, { path: `accounts/${owner}` })];
  }
  const findings: Finding[] = [];
  if (current.id !== record.id) {
    const message = `${owner} is now account ${current.id}, but the record names account ${record.id}: the name was renamed or recreated`;
    findings.push(finding("ACCOUNT_ID_MISMATCH", message, { path: `accounts/${owner}` }));
  } else if (current.kind !== record.kind) {
    const message = `${owner} is a ${current.kind} on GitHub, but the record says ${record.kind}`;
    findings.push(finding("ACCOUNT_KIND_MISMATCH", message, { path: `accounts/${owner}` }));
  }
  return findings;
}

/**
 * [O7]: a user acts for itself; an organization lists the people who act for it. The same
 * rule decides who may publish and who may yank (ADR-0145 [Y2], [Y3]).
 */
export function mayActForOwner(record: AccountRecord, authorId: number): boolean {
  if (record.kind === "user") return authorId === record.id;
  return record.publishers?.includes(authorId) ?? false;
}

/**
 * ADR-0142 [O6], [O7]: may the author of the pull request publish for the owner?
 */
export async function checkIdentity(input: IdentityInput): Promise<Finding[]> {
  const findings = await checkOwnerAccount(input);
  if (!mayActForOwner(input.record, input.authorId)) {
    const message = `account ${input.authorId} may not publish for ${input.owner}`;
    findings.push(finding("AUTHOR_NOT_ALLOWED", message, { path: `accounts/${input.owner}` }));
  }
  return findings;
}
