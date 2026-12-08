import type { ServiceDependencies } from "./dependencies.js";
import type { Env } from "./env.js";
import { errorResponse, jsonResponse } from "./json-response.js";
import { publish } from "./publish/index.js";
import type { RequestContext } from "./request-context.js";
import { ServiceError } from "./service-error.js";
import { createSession, revokeSession } from "./session/index.js";
import { publicationStatus } from "./status/index.js";
import { yank } from "./yank/index.js";

const STATUS_PATH = /^\/v1\/publications\/([^/]+)$/;

function methodNotAllowed(allowed: string): ServiceError {
  return new ServiceError(405, "METHOD_NOT_ALLOWED", `this address answers ${allowed} only`, { allow: allowed });
}

/** `GET /v1/login`: the public client id of the registry GitHub App, which `actus login` needs to start the device flow. */
function loginAnswer(env: Env): Response {
  const clientId = env.GITHUB_CLIENT_ID;
  if (clientId === undefined || clientId === "") {
    throw new ServiceError(503, "LOGIN_NOT_CONFIGURED", "the service has no GitHub client id; sign-in is not available");
  }
  return jsonResponse({ github_client_id: clientId });
}

async function route(request: Request, env: Env, dependencies: ServiceDependencies, context: RequestContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;
  if (pathname === "/v1/login") {
    if (method !== "GET") throw methodNotAllowed("GET");
    return loginAnswer(env);
  }
  if (pathname === "/v1/sessions") {
    if (method === "POST") return createSession(request, dependencies, context);
    if (method === "DELETE") return revokeSession(request, dependencies, context);
    throw methodNotAllowed("POST, DELETE");
  }
  if (pathname === "/v1/publications") {
    if (method !== "POST") throw methodNotAllowed("POST");
    return publish(request, env, dependencies, context);
  }
  if (pathname === "/v1/yanks") {
    if (method !== "POST") throw methodNotAllowed("POST");
    return yank(request, env, dependencies, context);
  }
  const status = STATUS_PATH.exec(pathname);
  if (status?.[1] !== undefined) {
    if (method !== "GET") throw methodNotAllowed("GET");
    return publicationStatus(status[1], dependencies);
  }
  throw new ServiceError(404, "NOT_FOUND", `there is nothing at ${pathname}`);
}

function toServiceError(error: unknown): ServiceError {
  if (error instanceof ServiceError) return error;
  return new ServiceError(500, "INTERNAL", "the service failed; try again later");
}

/**
 * The Worker's `fetch` handler (ADR-0143). It answers JSON, turns every failure into
 * `{"error":{"code","message"}}` and writes one log line per request ([P15]).
 */
export async function handleRequest(request: Request, env: Env, dependencies: ServiceDependencies): Promise<Response> {
  const context: RequestContext = {};
  let response: Response;
  let outcome = "ok";
  try {
    response = await route(request, env, dependencies, context);
  } catch (error) {
    const failure = toServiceError(error);
    outcome = failure.code;
    response = errorResponse(failure);
  }
  dependencies.log({
    method: request.method,
    path: new URL(request.url).pathname,
    status: response.status,
    outcome,
    ...(context.accountId === undefined ? {} : { accountId: context.accountId }),
    ...(context.package === undefined ? {} : { package: context.package }),
    ...(context.version === undefined ? {} : { version: context.version }),
  });
  return response;
}
