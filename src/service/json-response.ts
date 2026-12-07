import { ServiceError } from "./service-error.js";

export function jsonResponse(body: unknown, status = 200, headers: Readonly<Record<string, string>> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

/** `{"error":{"code","message"}}` for a service error. */
export function errorResponse(error: ServiceError): Response {
  return jsonResponse({ error: { code: error.code, message: error.message } }, error.status, error.headers);
}
