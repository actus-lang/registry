const NUMERIC = /^(?:0|[1-9][0-9]*)$/;

/** The digits of a number without a leading zero, compared as numbers of any size. */
function compareNumbers(left: string, right: string): number {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Semantic Versioning 2.0 rule 11 for one pre-release identifier: numbers before words, numbers by value, words by code point. */
function compareIdentifier(left: string, right: string): number {
  const leftIsNumber = NUMERIC.test(left);
  const rightIsNumber = NUMERIC.test(right);
  if (leftIsNumber && rightIsNumber) return compareNumbers(left, right);
  if (leftIsNumber !== rightIsNumber) return leftIsNumber ? -1 : 1;
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function comparePreRelease(left: readonly string[], right: readonly string[]): number {
  if (left.length === 0 || right.length === 0) {
    // A version without a pre-release is newer than the same version with one.
    return left.length === right.length ? 0 : left.length === 0 ? 1 : -1;
  }
  const shared = Math.min(left.length, right.length);
  for (let position = 0; position < shared; position += 1) {
    const order = compareIdentifier(left[position] ?? "", right[position] ?? "");
    if (order !== 0) return order;
  }
  return left.length === right.length ? 0 : left.length < right.length ? -1 : 1;
}

function split(version: string): { core: string[]; preRelease: string[] } {
  const dash = version.indexOf("-");
  const core = (dash === -1 ? version : version.slice(0, dash)).split(".");
  return { core, preRelease: dash === -1 ? [] : version.slice(dash + 1).split(".") };
}

/**
 * Semantic Versioning 2.0 precedence of two versions that `isVersion` accepts: negative when
 * `left` is older, positive when it is newer, 0 when they are equal. Pre-releases rank before
 * their release (`1.0.0-rc.1` < `1.0.0`).
 */
export function compareVersions(left: string, right: string): number {
  const first = split(left);
  const second = split(right);
  for (let position = 0; position < 3; position += 1) {
    const order = compareNumbers(first.core[position] ?? "0", second.core[position] ?? "0");
    if (order !== 0) return order;
  }
  return comparePreRelease(first.preRelease, second.preRelease);
}

/** Whether the version has a pre-release part. */
export function isPreRelease(version: string): boolean {
  return version.includes("-");
}
