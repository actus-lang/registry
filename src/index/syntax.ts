import { type Parsed, parsed, refused } from "../finding/index.js";

const OWNER_NAME = /^(?!-)(?!.*--)[a-z0-9-]{1,39}(?<!-)$/;
const PACKAGE_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const CHECKSUM = /^sha256:[0-9a-f]{64}$/;
const NUMERIC_IDENTIFIER = "(?:0|[1-9][0-9]*)";
const PRERELEASE_IDENTIFIER = `(?:${NUMERIC_IDENTIFIER}|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)`;
const VERSION = new RegExp(
  `^${NUMERIC_IDENTIFIER}\\.${NUMERIC_IDENTIFIER}\\.${NUMERIC_IDENTIFIER}` +
    `(?:-${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*)?$`,
);
const GITHUB_ACCOUNT = /^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/;
const GITHUB_REPOSITORY = /^[A-Za-z0-9._-]+$/;
const REPOSITORY_PREFIX = "https://github.com/";

/** An owner name of ADR-0139: lower case, digits and single hyphens, at most 39 characters. */
export function isOwnerName(text: string): boolean {
  return OWNER_NAME.test(text);
}

/** A package name of ADR-0139: starts with a letter, lower case, digits and `_`, at most 64 characters. */
export function isPackageName(text: string): boolean {
  return PACKAGE_NAME.test(text);
}

/** A semantic version 2.0 without build metadata. */
export function isVersion(text: string): boolean {
  return VERSION.test(text);
}

/** `sha256:` followed by 64 lower case hexadecimal digits. */
export function isChecksum(text: string): boolean {
  return CHECKSUM.test(text);
}

/** A positive integer that fits a JSON number exactly, such as a GitHub account id. */
export function isNumericId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export interface RepositoryAddress {
  readonly account: string;
  readonly repository: string;
}

/** REQ-PKG-0073: exactly `https://github.com/<account>/<repository>`. */
export function parseRepositoryUrl(url: string): Parsed<RepositoryAddress> {
  if (!url.startsWith(REPOSITORY_PREFIX)) {
    return refused(`repository must start with ${REPOSITORY_PREFIX}`);
  }
  const parts = url.slice(REPOSITORY_PREFIX.length).split("/");
  const [account, repository] = parts;
  if (parts.length !== 2 || account === undefined || repository === undefined) {
    return refused("repository must be https://github.com/<account>/<repository>");
  }
  if (!GITHUB_ACCOUNT.test(account)) return refused(`repository account "${account}" is not a GitHub account name`);
  const badName = !GITHUB_REPOSITORY.test(repository) || repository === "." || repository === "..";
  if (badName || repository.endsWith(".git")) {
    return refused(`repository name "${repository}" is not accepted`);
  }
  return parsed({ account, repository });
}
