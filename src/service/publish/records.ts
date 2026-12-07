import type { GitHubDirectory } from "../../github/index.js";
import type { AccountRecord } from "../../identity/index.js";
import { repositoryAddress, type Provenance, type SourceRecord } from "../../source/index.js";
import { ServiceError } from "../service-error.js";
import type { IndexState } from "./index-state.js";

export interface Resolved<Record> {
  readonly record: Record;
  /** True when the publication must add the record. */
  readonly isNew: boolean;
}

/** [O6]: the account record of the owner: the one on `main`, or for a first publication the one GitHub reports now. */
export async function resolveAccount(state: IndexState, owner: string, directory: GitHubDirectory): Promise<Resolved<AccountRecord>> {
  if (state.account !== undefined) return { record: state.account, isNew: false };
  const found = await directory.findAccount(owner);
  if (found === undefined) throw new ServiceError(422, "OWNER_ACCOUNT_NOT_FOUND", `GitHub has no account named ${owner}`);
  return { record: { provider: "github", id: found.id, kind: found.kind }, isNew: true };
}

/**
 * [O8]: the source binding: the one on `main`, or for a first publication of the package the
 * repository GitHub reports for the provenance, which must belong to the owner's account.
 */
export async function resolveSource(
  state: IndexState,
  account: AccountRecord,
  provenance: Provenance,
  directory: GitHubDirectory,
): Promise<Resolved<SourceRecord>> {
  if (state.binding !== undefined) return { record: state.binding, isNew: false };
  const address = repositoryAddress(provenance);
  const found = await directory.findRepository(address.account, address.repository);
  if (found === undefined) {
    throw new ServiceError(422, "REPOSITORY_NOT_FOUND", `GitHub has no repository ${address.account}/${address.repository}`);
  }
  if (found.ownerId !== account.id) {
    const message = `${address.account}/${address.repository} belongs to account ${found.ownerId}, not to the owner (account ${account.id})`;
    throw new ServiceError(422, "REPOSITORY_OWNER_MISMATCH", message);
  }
  return { record: { provider: "github", repositoryId: found.id }, isNew: true };
}
