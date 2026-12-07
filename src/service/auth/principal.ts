/** A publisher that signed in with a registry token ([P5], [P6]). */
export interface SessionPrincipal {
  readonly kind: "session";
  /** The numeric GitHub account id. */
  readonly accountId: number;
}

/** A GitHub Actions run, proven by its OpenID Connect token ([P7]). */
export interface WorkflowPrincipal {
  readonly kind: "workflow";
  readonly repositoryId: number;
  readonly repositoryOwnerId: number;
  /** The commit the workflow runs at. */
  readonly sha: string;
  readonly actorId: number;
}

export type Principal = SessionPrincipal | WorkflowPrincipal;

/**
 * The account id the request counts for in the rate limit and the log: the account of the
 * session, or the account that owns the repository of the workflow. It is a counting key, not
 * the publisher; the publisher is `publisherValue`.
 */
export function principalAccountId(principal: Principal): number {
  return principal.kind === "session" ? principal.accountId : principal.repositoryOwnerId;
}

/**
 * [P10]: the value of the `Publisher:` line: `github:<account id>` for a registry token, and
 * `github-workflow:<repository id>` for a workflow, which proves a repository, not a person.
 */
export function publisherValue(principal: Principal): string {
  return principal.kind === "session" ? `github:${principal.accountId}` : `github-workflow:${principal.repositoryId}`;
}
