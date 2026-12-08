/** Stable codes of the findings of the registry checks. A code is never reused. */
export const FINDING_CODES = [
  "PATH_NOT_ALLOWED",
  "PATH_DELETED",
  "PATH_SHAPE",
  "NO_PUBLICATION",
  "MULTIPLE_PUBLICATIONS",
  "UNRELATED_CHANGE",
  "INDEX_BASE_INVALID",
  "INDEX_BASE_CHANGED",
  "INDEX_APPEND_FORM",
  "INDEX_LINE_INVALID",
  "INDEX_NAME_MISMATCH",
  "INDEX_VERSION_EXISTS",
  "OWNERS_INVALID",
  "OWNERS_CHANGED",
  "OWNERS_NAME_MISSING",
  "PROVENANCE_MISSING",
  "PROVENANCE_EXISTS",
  "PROVENANCE_FORM",
  "PROVENANCE_TAG",
  "ACCOUNT_RECORD_MISSING",
  "ACCOUNT_RECORD_CHANGED",
  "ACCOUNT_RECORD_INVALID",
  "SOURCE_RECORD_MISSING",
  "SOURCE_RECORD_CHANGED",
  "SOURCE_RECORD_INVALID",
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_ID_MISMATCH",
  "ACCOUNT_KIND_MISMATCH",
  "AUTHOR_NOT_ALLOWED",
  "PUBLISHER_LINE_INVALID",
  "WORKFLOW_REPOSITORY_MISMATCH",
  "REPOSITORY_NOT_FOUND",
  "REPOSITORY_OWNER_MISMATCH",
  "SOURCE_BINDING_MISMATCH",
  "TAG_NOT_FOUND",
  "TAG_MOVED",
  "REBUILD_FAILED",
  "REBUILD_MISMATCH",
  "YANK_NOT_ALONE",
  "YANK_NOT_A_PERSON",
] as const;

export type FindingCode = (typeof FINDING_CODES)[number];

/** One reason a publication is refused. */
export interface Finding {
  readonly code: FindingCode;
  readonly message: string;
  /** The file in the pull request the finding is about, when there is one. */
  readonly path?: string;
  /** For a rebuild mismatch: the field that differs. */
  readonly field?: string;
  /** For a rebuild mismatch: the value the registry's build produced. */
  readonly expected?: string;
  /** For a rebuild mismatch: the value in the pull request. */
  readonly actual?: string;
}

export function finding(
  code: FindingCode,
  message: string,
  details: Omit<Finding, "code" | "message"> = {},
): Finding {
  return { code, message, ...details };
}

/** The result of parsing text that may be malformed. */
export type Parsed<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly message: string };

export function parsed<Value>(value: Value): Parsed<Value> {
  return { ok: true, value };
}

export function refused(message: string): Parsed<never> {
  return { ok: false, message };
}
