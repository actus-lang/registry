import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { ArchiveExistsError, S3Store } from "../../src/stores/index.js";
import { FakeFetch, type Responder } from "../fake-fetch.js";

function store(respond: Responder): { s3: S3Store; http: FakeFetch } {
  const http = new FakeFetch(respond);
  const s3 = new S3Store({
    endpoint: "https://acct.r2.cloudflarestorage.com/",
    bucket: "actus-packages",
    accessKeyId: "AKID",
    secretAccessKey: "secret",
    fetch: http.fetch,
  });
  return { s3, http };
}

const lockedBody = (code: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>The object is locked by the bucket policy.</Message></Error>`;

const ok = () => new Response(null, { status: 200 });

describe("S3Store archives", () => {
  it("puts an archive with a conditional, immutable, signed request", async () => {
    const { s3, http } = store(ok);
    await s3.putArchive("work/wire/1.0.0.tar", encodeUtf8("tar"));
    const request = http.requests[0]!;
    expect(request.method).toBe("PUT");
    expect(request.url).toBe("https://acct.r2.cloudflarestorage.com/actus-packages/work/wire/1.0.0.tar");
    expect(request.headers.get("if-none-match")).toBe("*");
    expect(request.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(request.headers.get("content-type")).toBe("application/x-tar");
    expect(request.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request/);
    expect(request.body).toEqual(encodeUtf8("tar"));
  });

  it("maps 412 to ArchiveExistsError", async () => {
    const { s3 } = store(() => new Response("exists", { status: 412 }));
    await expect(s3.putArchive("a/b/1.0.0.tar", encodeUtf8("x"))).rejects.toBeInstanceOf(ArchiveExistsError);
  });

  it("maps 409 ObjectLockedByBucketPolicy (R2 bucket lock) to ArchiveExistsError", async () => {
    const { s3 } = store(() => new Response(lockedBody("ObjectLockedByBucketPolicy"), { status: 409 }));
    await expect(s3.putArchive("a/b/1.0.0.tar", encodeUtf8("x"))).rejects.toBeInstanceOf(ArchiveExistsError);
  });

  it("does not turn another 409 code into ArchiveExistsError", async () => {
    const { s3 } = store(() => new Response(lockedBody("OperationAborted"), { status: 409 }));
    const put = s3.putArchive("a/b/1.0.0.tar", encodeUtf8("x"));
    await expect(put).rejects.toThrow("status 409");
    await expect(put).rejects.not.toBeInstanceOf(ArchiveExistsError);
  });

  it("throws with the status and a body excerpt on another error", async () => {
    const { s3 } = store(() => new Response("AccessDenied", { status: 403 }));
    await expect(s3.putArchive("a/b/1.0.0.tar", encodeUtf8("x"))).rejects.toThrow(/status 403: AccessDenied/);
  });
});

describe("S3Store files", () => {
  it("puts config.json as JSON with a short cache and no condition", async () => {
    const { s3, http } = store(ok);
    await s3.putFile("config.json", encodeUtf8("{}"));
    const request = http.requests[0]!;
    expect(request.headers.get("content-type")).toBe("application/json");
    expect(request.headers.get("cache-control")).toBe("public, max-age=60");
    expect(request.headers.has("if-none-match")).toBe(false);
  });

  it("puts an index file as plain text", async () => {
    const { s3, http } = store(ok);
    await s3.putFile("index/work/wire", encodeUtf8("{}\n"));
    expect(http.requests[0]!.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  });

  it("does not turn 412 into ArchiveExistsError for a file", async () => {
    const { s3 } = store(() => new Response("no", { status: 412 }));
    await expect(s3.putFile("owners/work", encodeUtf8("wire\n"))).rejects.toThrow("status 412");
  });
});

describe("S3Store locked files", () => {
  it("does not turn 409 ObjectLockedByBucketPolicy into ArchiveExistsError for a file", async () => {
    const { s3 } = store(() => new Response(lockedBody("ObjectLockedByBucketPolicy"), { status: 409 }));
    const put = s3.putFile("owners/work", encodeUtf8("wire\n"));
    await expect(put).rejects.toThrow("status 409");
    await expect(put).rejects.not.toBeInstanceOf(ArchiveExistsError);
  });
});

describe("S3Store reads", () => {
  it("has: HEAD maps 200 to true and 404 to false", async () => {
    const { s3, http } = store((request) => new Response(null, { status: request.url.endsWith("/yes") ? 200 : 404 }));
    expect([await s3.has("yes"), await s3.has("no")]).toEqual([true, false]);
    expect(http.requests[0]!.method).toBe("HEAD");
  });

  it("has: another status throws", async () => {
    const { s3 } = store(() => new Response(null, { status: 500 }));
    await expect(s3.has("x")).rejects.toThrow("status 500");
  });

  it("get: returns the bytes, or undefined for 404", async () => {
    const { s3, http } = store((request) => (request.url.endsWith("/yes") ? new Response("body") : new Response(null, { status: 404 })));
    expect(await s3.get("yes")).toEqual(encodeUtf8("body"));
    expect(await s3.get("no")).toBeUndefined();
    expect(http.requests[0]!.method).toBe("GET");
    expect(http.requests[0]!.headers.get("authorization")).toContain("AWS4-HMAC-SHA256");
  });
});

describe("S3Store keys", () => {
  it.each(["../escape", "a/../b", "/absolute", "a//b", "", "a/./b"])("refuses the key %j before any request", async (key) => {
    const { s3, http } = store(ok);
    await expect(s3.putFile(key, encodeUtf8("x"))).rejects.toThrow("invalid store key");
    expect(http.requests).toHaveLength(0);
  });
});
