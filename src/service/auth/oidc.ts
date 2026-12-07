import { type JWTPayload, createLocalJWKSet, errors, jwtVerify } from "jose";
import { isNumericId } from "../../index/index.js";
import { ServiceError } from "../service-error.js";
import type { JwksSource } from "./jwks-cache.js";
import type { WorkflowPrincipal } from "./principal.js";

export const GITHUB_ACTIONS_ISSUER = "https://token.actions.githubusercontent.com";

const COMMIT = /^[0-9a-f]{40}$/;

export interface OidcOptions {
  readonly jwks: JwksSource;
  readonly audience: string;
  readonly now: () => Date;
}

function invalid(message: string): ServiceError {
  return new ServiceError(401, "OIDC_TOKEN_INVALID", message);
}

async function verifySignedClaims(token: string, options: OidcOptions): Promise<JWTPayload> {
  const check = async (refresh: boolean): Promise<JWTPayload> => {
    const keys = createLocalJWKSet(await options.jwks.get(refresh));
    const result = await jwtVerify(token, keys, {
      issuer: GITHUB_ACTIONS_ISSUER,
      audience: options.audience,
      algorithms: ["RS256"],
      currentDate: options.now(),
    });
    return result.payload;
  };
  try {
    return await check(false);
  } catch (error) {
    if (!(error instanceof errors.JWKSNoMatchingKey)) throw error;
    return check(true);
  }
}

function numericClaim(claims: JWTPayload, name: string): number {
  const text = claims[name];
  const value = typeof text === "string" && /^[0-9]+$/.test(text) ? Number(text) : undefined;
  if (!isNumericId(value)) throw invalid(`the token has no valid claim "${name}"`);
  return value;
}

/**
 * [P7]: checks the signature against the keys GitHub publishes, the issuer, the audience and the
 * expiry of a GitHub Actions token, and reads the claims the registry compares with its records.
 */
export async function verifyWorkflowToken(token: string, options: OidcOptions): Promise<WorkflowPrincipal> {
  let claims: JWTPayload;
  try {
    claims = await verifySignedClaims(token, options);
  } catch (error) {
    if (error instanceof errors.JOSEError) throw invalid(`the OpenID Connect token is not accepted: ${error.code}`);
    throw new ServiceError(502, "UPSTREAM_FAILED", "the GitHub Actions signing keys could not be read");
  }
  const sha = claims["sha"];
  if (typeof sha !== "string" || !COMMIT.test(sha)) throw invalid('the token has no valid claim "sha"');
  return {
    kind: "workflow",
    repositoryId: numericClaim(claims, "repository_id"),
    repositoryOwnerId: numericClaim(claims, "repository_owner_id"),
    sha,
    actorId: numericClaim(claims, "actor_id"),
  };
}
