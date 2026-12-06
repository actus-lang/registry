export interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: Uint8Array | undefined;
}

export type Responder = (request: RecordedRequest) => Response;

/** A `fetch` for tests: records every request and answers with `respond`. No network. */
export class FakeFetch {
  readonly requests: RecordedRequest[] = [];

  constructor(private readonly respond: Responder) {}

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const body = request.body === null ? undefined : new Uint8Array(await request.arrayBuffer());
    const recorded: RecordedRequest = { url: request.url, method: request.method, headers: request.headers, body };
    this.requests.push(recorded);
    return this.respond(recorded);
  };
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
