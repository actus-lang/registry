import { isNumericId } from "../../index/index.js";
import { githubHeaders } from "../../github/index.js";
import type { ServiceDependencies } from "../dependencies.js";
import { jsonResponse } from "../json-response.js";
import { readJsonObject, requiredString } from "../request-body.js";
import type { RequestContext } from "../request-context.js";
import { ServiceError } from "../service-error.js";
import { hashRegistryToken, makeRegistryToken } from "./token.js";

const SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;
const GITHUB_USER_URL = "https://api.github.com/user";

interface GitHubUser {
  readonly id: number;
  readonly login: string;
}

/** The account a GitHub user token belongs to. The token is used for this one call and never kept. */
async function readGitHubUser(githubToken: string, fetchImpl: typeof fetch): Promise<GitHubUser> {
  const response = await fetchImpl(GITHUB_USER_URL, { headers: githubHeaders(githubToken) });
  if (response.status === 401 || response.status === 403) {
    throw new ServiceError(401, "GITHUB_TOKEN_REJECTED", "GitHub did not accept the token");
  }
  if (!response.ok) throw new ServiceError(502, "UPSTREAM_FAILED", `GitHub answered ${response.status} to the account lookup`);
  const body = (await response.json()) as Record<string, unknown>;
  const { id, login, type } = body;
  if (!isNumericId(id) || typeof login !== "string") {
    throw new ServiceError(502, "UPSTREAM_FAILED", "GitHub answered the account lookup in an unexpected form");
  }
  if (type !== "User") {
    throw new ServiceError(403, "GITHUB_TOKEN_REJECTED", "only a GitHub user can sign in; the token belongs to another kind of account");
  }
  return { id, login };
}

/**
 * [P5], [P6]: `POST /v1/sessions` turns a GitHub user token into a registry token. The registry
 * stores only the SHA-256 of the registry token; the GitHub token is dropped after one call.
 */
export async function createSession(request: Request, dependencies: ServiceDependencies, context: RequestContext): Promise<Response> {
  const githubToken = requiredString(await readJsonObject(request), "github_token");
  const user = await readGitHubUser(githubToken, dependencies.fetch);
  context.accountId = user.id;
  const token = makeRegistryToken(dependencies.randomBytes);
  const createdAt = dependencies.now().getTime();
  const expiresAt = createdAt + SESSION_LIFETIME_MS;
  await dependencies.sessions.put(await hashRegistryToken(token), { accountId: user.id, createdAt, expiresAt });
  return jsonResponse({ token, account: { id: user.id, login: user.login }, expires_at: new Date(expiresAt).toISOString() }, 201);
}
