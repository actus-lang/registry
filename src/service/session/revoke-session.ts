import { bearerToken } from "../auth/bearer.js";
import type { ServiceDependencies } from "../dependencies.js";
import { jsonResponse } from "../json-response.js";
import type { RequestContext } from "../request-context.js";
import { ServiceError } from "../service-error.js";
import { REGISTRY_TOKEN_PREFIX, hashRegistryToken } from "./token.js";

/** [P5]: `DELETE /v1/sessions` revokes the registry token that signs the request. */
export async function revokeSession(request: Request, dependencies: ServiceDependencies, context: RequestContext): Promise<Response> {
  const token = bearerToken(request);
  if (token === undefined || !token.startsWith(REGISTRY_TOKEN_PREFIX)) {
    throw new ServiceError(401, "UNAUTHENTICATED", "send the registry token as Authorization: Bearer <token>");
  }
  const hash = await hashRegistryToken(token);
  const session = await dependencies.sessions.find(hash);
  if (session === undefined) throw new ServiceError(401, "UNAUTHENTICATED", "the registry token is not known");
  context.accountId = session.accountId;
  await dependencies.sessions.delete(hash);
  return jsonResponse({ revoked: true });
}
