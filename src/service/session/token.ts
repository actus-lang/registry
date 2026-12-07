import { base64url } from "jose";

/** The prefix of every registry token, so a token is told from an OpenID Connect token by its first characters. */
export const REGISTRY_TOKEN_PREFIX = "actus_";

const TOKEN_BYTES = 32;

/** [P6]: a registry token is 32 random bytes in base64url behind the prefix. */
export function makeRegistryToken(randomBytes: (length: number) => Uint8Array): string {
  return `${REGISTRY_TOKEN_PREFIX}${base64url.encode(randomBytes(TOKEN_BYTES))}`;
}

/** The SHA-256 of a registry token as 64 lower case hex digits; the only form the service stores. */
export async function hashRegistryToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
