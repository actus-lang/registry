import type { ActionEnvironment } from "../runtime/index.js";

/** The audience the registry service expects in the token (ADR-0143 [P7]). */
export const REGISTRY_AUDIENCE = "registry.actus-lang.org";

const MISSING_PERMISSION =
  "the workflow cannot request an OpenID Connect token; add `permissions: id-token: write` (and `contents: read`) to the job";

/** Prints the workflow command that hides `secret` in the log; a runner redacts it from then on. */
export function maskSecret(secret: string, write: (text: string) => void = (text) => process.stdout.write(text)): void {
  write(`::add-mask::${secret}\n`);
}

/**
 * ADR-0143 [P7]: asks GitHub for the OpenID Connect token of this run with the audience of the
 * registry. It fails with a plain message when the job has no `id-token: write` permission, and it
 * masks the token before anything else sees it.
 */
export async function requestWorkflowToken(
  env: ActionEnvironment,
  fetchFunction: typeof fetch,
  mask: (secret: string) => void = (secret) => maskSecret(secret),
): Promise<string> {
  const address = env["ACTIONS_ID_TOKEN_REQUEST_URL"];
  const requestToken = env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"];
  if (address === undefined || address === "" || requestToken === undefined || requestToken === "") {
    throw new Error(MISSING_PERMISSION);
  }
  mask(requestToken);
  const url = `${address}${address.includes("?") ? "&" : "?"}audience=${encodeURIComponent(REGISTRY_AUDIENCE)}`;
  const response = await fetchFunction(url, { headers: { authorization: `Bearer ${requestToken}`, accept: "application/json" } });
  if (!response.ok) throw new Error(`GitHub refused the OpenID Connect token request (status ${response.status}); ${MISSING_PERMISSION}`);
  const answer: unknown = await response.json().catch(() => undefined);
  const value = typeof answer === "object" && answer !== null ? (answer as Record<string, unknown>)["value"] : undefined;
  if (typeof value !== "string" || value === "") throw new Error("GitHub answered the OpenID Connect token request without a token");
  mask(value);
  return value;
}
