import { AwsClient } from "aws4fetch";
import { ArchiveExistsError, type Store } from "./store.js";
import { storeKeySegments } from "./key.js";

const EXCERPT_LENGTH = 300;
const ARCHIVE_CACHE = "public, max-age=31536000, immutable";
const FILE_CACHE = "public, max-age=60";

export interface S3StoreOptions {
  /** For example `https://<account>.r2.cloudflarestorage.com`; keys are path style: `<endpoint>/<bucket>/<key>`. */
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly fetch: typeof fetch;
  /** The signing region; `auto` for R2. */
  readonly region?: string;
}

/** A store in an S3 compatible bucket (Cloudflare R2, ADR-0142 [O13], [O14]). Requests are signed with SigV4. */
export class S3Store implements Store {
  private readonly client: AwsClient;
  private readonly base: string;

  constructor(private readonly options: S3StoreOptions) {
    this.client = new AwsClient({
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      service: "s3",
      region: options.region ?? "auto",
    });
    this.base = `${options.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(options.bucket)}`;
  }

  /**
   * A conditional PUT (`If-None-Match: *`). An archive that already exists is `ArchiveExistsError`
   * in both ways a bucket refuses it: 412 (the precondition failed) and 409 with the S3 error code
   * `ObjectLockedByBucketPolicy` (Cloudflare R2 answers so for an object under a bucket lock rule,
   * before it looks at the precondition). Any other 409 is an ordinary failure.
   */
  async putArchive(key: string, bytes: Uint8Array): Promise<void> {
    const response = await this.send("PUT", key, bytes, {
      "Content-Type": "application/x-tar",
      "Cache-Control": ARCHIVE_CACHE,
      "If-None-Match": "*",
    });
    if (response.status === 412) throw new ArchiveExistsError(key);
    if (response.status === 409 && (await isLockedByBucketPolicy(response))) throw new ArchiveExistsError(key);
    await expectOk(response, "PUT", key);
  }

  async putFile(key: string, bytes: Uint8Array): Promise<void> {
    const contentType = key === "config.json" ? "application/json" : "text/plain; charset=utf-8";
    const response = await this.send("PUT", key, bytes, { "Content-Type": contentType, "Cache-Control": FILE_CACHE });
    await expectOk(response, "PUT", key);
  }

  async has(key: string): Promise<boolean> {
    const response = await this.send("HEAD", key);
    if (response.status === 404) return false;
    await expectOk(response, "HEAD", key);
    return true;
  }

  async get(key: string): Promise<Uint8Array | undefined> {
    const response = await this.send("GET", key);
    if (response.status === 404) return undefined;
    await expectOk(response, "GET", key);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** `aws4fetch` signs the request; the injected `fetch` sends it (the library itself only calls the global one). */
  private async send(method: string, key: string, body?: Uint8Array, headers: Record<string, string> = {}): Promise<Response> {
    const path = storeKeySegments(key).map(encodeURIComponent).join("/");
    const init: RequestInit = { method, headers, ...(body === undefined ? {} : { body }) };
    return this.options.fetch(await this.client.sign(`${this.base}/${path}`, init));
  }
}

/** Whether an S3 error body carries the `<Code>` `ObjectLockedByBucketPolicy`; the message text is not read. */
async function isLockedByBucketPolicy(response: Response): Promise<boolean> {
  const code = /<Code>\s*([^<]*?)\s*<\/Code>/.exec(await response.clone().text())?.[1];
  return code === "ObjectLockedByBucketPolicy";
}

async function expectOk(response: Response, method: string, key: string): Promise<void> {
  if (response.ok) return;
  const text = method === "HEAD" ? "" : await response.text();
  throw new Error(`S3 ${method} ${key}: status ${response.status}: ${text.slice(0, EXCERPT_LENGTH)}`);
}
