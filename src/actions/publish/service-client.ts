/** The answer of `GET /v1/publications/<id>` ([P4]). */
export interface PublicationOutcome {
  readonly state: string;
  readonly url: string;
  readonly findings: readonly { readonly code: string; readonly message: string }[];
}

/** The states after which nothing changes any more. */
const FINAL_STATES = ["published", "refused", "failed"];

export function isFinalState(state: string): boolean {
  return FINAL_STATES.includes(state);
}

export interface ServiceConnection {
  /** The base address of the service, https, without a trailing slash. */
  readonly service: string;
  readonly fetch: typeof fetch;
}

function recordOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return recordOf(await response.json().catch(() => undefined));
}

/** The message of a `{"error":{"code","message"}}` answer, or the status when it has none. */
function failure(action: string, response: Response, body: Record<string, unknown>): Error {
  const error = recordOf(body["error"]);
  const code = typeof error["code"] === "string" ? `${error["code"]}: ` : "";
  const message = typeof error["message"] === "string" ? error["message"] : `status ${response.status}`;
  return new Error(`the registry service refused ${action} (status ${response.status}): ${code}${message}`);
}

/** `POST <service>/v1/publications` with the workflow's token; resolves to the pull request number ([P3]). */
export async function sendPublication(
  connection: ServiceConnection,
  token: string,
  publication: { readonly indexLine: string; readonly provenance: string },
): Promise<{ readonly id: number; readonly url: string }> {
  const response = await connection.fetch(`${connection.service}/v1/publications`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ index_line: publication.indexLine, provenance: publication.provenance }),
  });
  const body = await readJson(response);
  if (!response.ok) throw failure("the publication", response, body);
  const id = body["id"];
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new Error("the registry service accepted the publication without a number");
  return { id, url: typeof body["url"] === "string" ? body["url"] : "" };
}

/** `GET <service>/v1/publications/<id>`: the state, the address and the findings of the check. */
export async function readPublication(connection: ServiceConnection, id: number): Promise<PublicationOutcome> {
  const response = await connection.fetch(`${connection.service}/v1/publications/${id}`, { headers: { accept: "application/json" } });
  const body = await readJson(response);
  if (!response.ok) throw failure("the status request", response, body);
  const state = body["state"];
  if (typeof state !== "string") throw new Error("the registry service answered without a state");
  const findings = Array.isArray(body["findings"]) ? (body["findings"] as unknown[]).map(recordOf) : [];
  return {
    state,
    url: typeof body["url"] === "string" ? body["url"] : "",
    findings: findings.map((entry) => ({
      code: typeof entry["code"] === "string" ? entry["code"] : "CHECK_FAILED",
      message: typeof entry["message"] === "string" ? entry["message"] : "",
    })),
  };
}
