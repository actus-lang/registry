import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { DirectoryStore, S3Store, type NamedStore } from "../../src/stores/index.js";
import { planUpload, runUpload } from "../../src/upload/index.js";
import { FakeFetch } from "../fake-fetch.js";
import { RecordingStore } from "../recording-store.js";
import { ARCHIVE_BYTES, ARCHIVE_KEY, CONFIG_JSON, appendedVersion } from "./upload-fixtures.js";

let root = "";
let archivePath = "";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-upload-"));
  archivePath = join(root, "built.tar");
  await writeFile(archivePath, ARCHIVE_BYTES);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function twoStores(): { named: NamedStore[]; recorders: RecordingStore[]; plain: DirectoryStore[] } {
  const plain = [new DirectoryStore(join(root, "a")), new DirectoryStore(join(root, "b"))];
  const recorders = plain.map((store) => new RecordingStore(store));
  return { plain, recorders, named: recorders.map((store, position) => ({ name: position === 0 ? "first" : "second", store })) };
}

async function upload(stores: NamedStore[], archives: ReadonlyMap<string, string> = new Map([[ARCHIVE_KEY, archivePath]])) {
  const { before, after } = appendedVersion();
  return runUpload({ plan: planUpload(before, after), archives, stores, afterTree: after, configJson: CONFIG_JSON });
}

describe("runUpload order", () => {
  it("writes every archive, then the index and names files, then config.json, in every store", async () => {
    const { named, recorders } = twoStores();
    await upload(named);
    for (const recorder of recorders) {
      expect(recorder.writes).toEqual([`archive ${ARCHIVE_KEY}`, "file index/work/wire", "file owners/work", "file config.json"]);
    }
  });

  it("stores the bytes of the archive, the index file and config.json", async () => {
    const { named, plain } = twoStores();
    await upload(named);
    const { after } = appendedVersion();
    expect(await plain[1]?.get(ARCHIVE_KEY)).toEqual(ARCHIVE_BYTES);
    expect(await plain[1]?.get("index/work/wire")).toEqual(after.get("index/work/wire"));
    expect(await plain[0]?.get("config.json")).toEqual(CONFIG_JSON);
  });

  it("reports each write by store", async () => {
    const { named } = twoStores();
    const report = await upload(named);
    expect(report.writes.filter((write) => write.store === "second").map((write) => [write.key, write.outcome])).toEqual([
      [ARCHIVE_KEY, "written"],
      ["index/work/wire", "written"],
      ["owners/work", "written"],
      ["config.json", "written"],
    ]);
  });
});

describe("runUpload checks", () => {
  it("refuses an archive whose sha256 is not the line's, before any store is touched", async () => {
    const { named, recorders } = twoStores();
    await writeFile(archivePath, encodeUtf8("tampered"));
    await expect(upload(named)).rejects.toThrow("the index line says");
    expect(recorders.flatMap((recorder) => recorder.writes)).toEqual([]);
  });

  it("refuses when no archive was built for a publication", async () => {
    const { named } = twoStores();
    await expect(upload(named, new Map())).rejects.toThrow(`no archive was built for work/wire 1.1.0 (key ${ARCHIVE_KEY})`);
  });

  it("accepts an existing archive with the same bytes", async () => {
    const { named, plain } = twoStores();
    await plain[0]?.putArchive(ARCHIVE_KEY, ARCHIVE_BYTES);
    const report = await upload(named);
    expect(report.writes.find((write) => write.store === "first" && write.key === ARCHIVE_KEY)?.outcome).toBe("already-present");
    expect(await plain[0]?.has("index/work/wire")).toBe(true);
  });

  it("accepts an archive an R2 bucket lock refuses with 409 when the stored bytes are the same", async () => {
    const lock = `<Error><Code>ObjectLockedByBucketPolicy</Code><Message>The object is locked by the bucket policy.</Message></Error>`;
    const http = new FakeFetch((request) => {
      if (request.method === "GET") return new Response(ARCHIVE_BYTES, { status: 200 });
      return request.headers.has("if-none-match") ? new Response(lock, { status: 409 }) : new Response(null, { status: 200 });
    });
    const s3 = new S3Store({ endpoint: "https://acct.r2.cloudflarestorage.com", bucket: "b", accessKeyId: "A", secretAccessKey: "s", fetch: http.fetch });
    const report = await upload([{ name: "r2", store: s3 }]);
    expect(report.writes.find((write) => write.key === ARCHIVE_KEY)?.outcome).toBe("already-present");
    expect(http.requests.some((request) => request.method === "PUT" && request.url.endsWith("config.json"))).toBe(true);
  });

  it("refuses an existing archive with other bytes and writes no index", async () => {
    const { named, plain } = twoStores();
    await plain[0]?.putArchive(ARCHIVE_KEY, encodeUtf8("someone else's bytes"));
    await expect(upload(named)).rejects.toThrow("holds a different archive");
    expect(await plain[0]?.has("index/work/wire")).toBe(false);
  });

  it("derives the key below the base URL when one is given", async () => {
    const { named, plain } = twoStores();
    const { before, after } = appendedVersion();
    const config = encodeUtf8('{"dl":"https://example.com/registry/pkg/{owner}/{name}/{version}.tar"}');
    await runUpload({
      plan: planUpload(before, after),
      archives: new Map([["pkg/work/wire/1.1.0.tar", archivePath]]),
      stores: named,
      afterTree: after,
      configJson: config,
      baseUrl: "https://example.com/registry",
    });
    expect(await plain[0]?.has("pkg/work/wire/1.1.0.tar")).toBe(true);
  });
});
