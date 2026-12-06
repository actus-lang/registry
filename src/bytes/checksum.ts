import { createHash } from "node:crypto";

/** The checksum of bytes in the form of an index line: `sha256:` and 64 lower case hex digits. */
export function sha256Checksum(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}
