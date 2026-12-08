/** Stable codes of the errors the service answers with. A code is never reused. */
export const SERVICE_ERROR_CODES = [
  "NOT_FOUND",
  "METHOD_NOT_ALLOWED",
  "BODY_TOO_LARGE",
  "BAD_REQUEST",
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "OIDC_TOKEN_INVALID",
  "GITHUB_TOKEN_REJECTED",
  "INDEX_LINE_INVALID",
  "PROVENANCE_INVALID",
  "PROVENANCE_TAG",
  "VERSION_EXISTS",
  "OWNER_ACCOUNT_NOT_FOUND",
  "PUBLISHER_NOT_ALLOWED",
  "OIDC_OWNER_MISMATCH",
  "OIDC_COMMIT_MISMATCH",
  "OIDC_REPOSITORY_MISMATCH",
  "REPOSITORY_NOT_FOUND",
  "REPOSITORY_OWNER_MISMATCH",
  "RATE_LIMITED",
  "PULL_REQUEST_OPEN",
  "INDEX_STATE_INVALID",
  "UPSTREAM_FAILED",
  "AUTO_MERGE_FAILED",
  "INTERNAL",
  "LOGIN_NOT_CONFIGURED",
  "NOT_A_PERSON",
  "VERSION_NOT_FOUND",
  "NOT_OWNER",
  "ALREADY_YANKED",
  "NOT_YANKED",
] as const;

export type ServiceErrorCode = (typeof SERVICE_ERROR_CODES)[number];

/** An error that is answered to the caller as `{"error":{"code","message"}}` with its HTTP status. */
export class ServiceError extends Error {
  constructor(
    readonly status: number,
    readonly code: ServiceErrorCode,
    message: string,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(message);
    this.name = "ServiceError";
  }
}
