import { isOwnerName, isPackageName, isVersion } from "../../index/index.js";
import { requiredString } from "../request-body.js";
import { ServiceError } from "../service-error.js";

/** The longest reason a yank may carry ([Y2]), in characters. */
export const MAX_REASON_LENGTH = 500;

/** The yank in a `POST /v1/yanks` body, parsed and checked for form ([Y2]). */
export interface YankRequest {
  readonly owner: string;
  readonly packageName: string;
  readonly version: string;
  /** `true` to yank the version, `false` to take the yank back. */
  readonly yanked: boolean;
  /** The reason for the record; absent when the body has none. */
  readonly reason?: string;
}

function readName(text: string): { owner: string; packageName: string } {
  const [owner, packageName, ...rest] = text.split("/");
  const valid = rest.length === 0 && owner !== undefined && packageName !== undefined && isOwnerName(owner) && isPackageName(packageName);
  if (!valid) throw new ServiceError(400, "BAD_REQUEST", '"name" must be <owner>/<name>');
  return { owner, packageName };
}

function readReason(body: Readonly<Record<string, unknown>>): string | undefined {
  const reason = body["reason"];
  if (reason === undefined || reason === "") return undefined;
  if (typeof reason !== "string") throw new ServiceError(400, "BAD_REQUEST", 'field "reason" must be a string');
  if ([...reason].length > MAX_REASON_LENGTH) {
    throw new ServiceError(400, "BAD_REQUEST", `field "reason" is longer than ${MAX_REASON_LENGTH} characters`);
  }
  return reason;
}

/** [Y2]: the name, the version, the flag `yanked` and the optional reason. */
export function parseYankRequest(body: Readonly<Record<string, unknown>>): YankRequest {
  const { owner, packageName } = readName(requiredString(body, "name"));
  const version = requiredString(body, "version");
  if (!isVersion(version)) throw new ServiceError(400, "BAD_REQUEST", `"${version}" is not a version`);
  const yanked = body["yanked"];
  if (typeof yanked !== "boolean") throw new ServiceError(400, "BAD_REQUEST", 'field "yanked" must be true or false');
  const reason = readReason(body);
  return { owner, packageName, version, yanked, ...(reason === undefined ? {} : { reason }) };
}
