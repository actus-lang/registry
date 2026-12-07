import { decodeUtf8 } from "../bytes/index.js";
import { ServiceError } from "./service-error.js";

/** [P9]: a request body above this size is refused. */
export const MAX_BODY_BYTES = 64 * 1024;

function tooLarge(): ServiceError {
  return new ServiceError(413, "BODY_TOO_LARGE", `the request body is larger than ${MAX_BODY_BYTES} bytes`);
}

async function readLimited(request: Request): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw tooLarge();
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const chunk = (await reader.read()) as { done: boolean; value?: Uint8Array };
    const { done, value } = chunk;
    if (done || value === undefined) break;
    total += value.length;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** The JSON object in the body of the request; refused when it is too large, not UTF-8, not JSON or not an object. */
export async function readJsonObject(request: Request): Promise<Readonly<Record<string, unknown>>> {
  const text = decodeUtf8(await readLimited(request));
  if (text === undefined) throw new ServiceError(400, "BAD_REQUEST", "the request body is not valid UTF-8");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ServiceError(400, "BAD_REQUEST", "the request body is not JSON");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw new ServiceError(400, "BAD_REQUEST", "the request body must be a JSON object");
  }
  return json as Record<string, unknown>;
}

/** A string field of a request body, or a `BAD_REQUEST` error. */
export function requiredString(body: Readonly<Record<string, unknown>>, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || value === "") {
    throw new ServiceError(400, "BAD_REQUEST", `field "${key}" must be a non-empty string`);
  }
  return value;
}
