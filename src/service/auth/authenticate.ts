import { REGISTRY_TOKEN_PREFIX, hashRegistryToken } from "../session/token.js";
import type { ServiceDependencies } from "../dependencies.js";
import { ServiceError } from "../service-error.js";
import { bearerToken } from "./bearer.js";
import { verifyWorkflowToken } from "./oidc.js";
import type { Principal } from "./principal.js";

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

async function authenticateSession(token: string, dependencies: ServiceDependencies): Promise<Principal> {
  const session = await dependencies.sessions.find(await hashRegistryToken(token));
  if (session === undefined) throw new ServiceError(401, "UNAUTHENTICATED", "the registry token is not known");
  if (session.expiresAt <= dependencies.now().getTime()) {
    throw new ServiceError(401, "SESSION_EXPIRED", "the registry token has expired; run actus login");
  }
  return { kind: "session", accountId: session.accountId };
}

/**
 * [P6], [P7]: who sends the request. A token with the registry prefix is a session; a token in the
 * form of a JWT is a GitHub Actions token; anything else, or no token, is refused with 401.
 */
export async function authenticate(request: Request, audience: string, dependencies: ServiceDependencies): Promise<Principal> {
  const token = bearerToken(request);
  if (token === undefined) {
    throw new ServiceError(401, "UNAUTHENTICATED", "send a registry token or a GitHub Actions token as Authorization: Bearer <token>");
  }
  if (token.startsWith(REGISTRY_TOKEN_PREFIX)) return authenticateSession(token, dependencies);
  if (JWT_SHAPE.test(token)) {
    return verifyWorkflowToken(token, { jwks: dependencies.jwks, audience, now: dependencies.now });
  }
  throw new ServiceError(401, "UNAUTHENTICATED", "the token is neither a registry token nor a GitHub Actions token");
}
