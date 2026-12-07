import type { Principal } from "../auth/principal.js";
import type { AccountRecord } from "../../identity/index.js";
import type { Provenance, SourceRecord } from "../../source/index.js";
import { ServiceError } from "../service-error.js";

/**
 * [P8], [O7]: a registry token publishes for a user owner as that user, and for an organisation
 * when the account is in its `publishers`. [P7]: a workflow publishes when the account that owns
 * its repository is the owner and the commit it runs at is the commit of the provenance.
 */
export function checkPublisher(principal: Principal, account: AccountRecord, provenance: Provenance): void {
  if (principal.kind === "session") {
    const allowed = account.kind === "user" ? principal.accountId === account.id : (account.publishers?.includes(principal.accountId) ?? false);
    if (!allowed) throw new ServiceError(403, "PUBLISHER_NOT_ALLOWED", `account ${principal.accountId} may not publish for this owner`);
    return;
  }
  if (principal.repositoryOwnerId !== account.id) {
    const message = `the workflow's repository belongs to account ${principal.repositoryOwnerId}, not to the owner (account ${account.id})`;
    throw new ServiceError(403, "OIDC_OWNER_MISMATCH", message);
  }
  if (principal.sha !== provenance.commit) {
    const message = `the workflow runs at commit ${principal.sha}, but the provenance records ${provenance.commit}`;
    throw new ServiceError(403, "OIDC_COMMIT_MISMATCH", message);
  }
}

/** [P7]: the repository of a workflow is the repository the package is bound to. */
export function checkWorkflowRepository(principal: Principal, binding: SourceRecord): void {
  if (principal.kind === "workflow" && principal.repositoryId !== binding.repositoryId) {
    const message = `the workflow's repository is ${principal.repositoryId}, but the package is bound to repository ${binding.repositoryId}`;
    throw new ServiceError(403, "OIDC_REPOSITORY_MISMATCH", message);
  }
}
