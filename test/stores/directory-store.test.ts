import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { ArchiveExistsError, DirectoryStore } from "../../src/stores/index.js";

let root = "";
let store: DirectoryStore;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-store-"));
  store = new DirectoryStore(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("DirectoryStore archives", () => {
  it("writes an archive under its key", async () => {
    await store.putArchive("work/wire/1.0.0.tar", encodeUtf8("one"));
    expect(await readFile(join(root, "work/wire/1.0.0.tar"), "utf8")).toBe("one");
  });

  it("refuses to overwrite an archive", async () => {
    await store.putArchive("work/wire/1.0.0.tar", encodeUtf8("one"));
    await expect(store.putArchive("work/wire/1.0.0.tar", encodeUtf8("two"))).rejects.toBeInstanceOf(ArchiveExistsError);
  });

  it("keeps the first bytes when an overwrite is refused", async () => {
    await store.putArchive("a.tar", encodeUtf8("one"));
    await store.putArchive("a.tar", encodeUtf8("two")).catch(() => undefined);
    expect(await readFile(join(root, "a.tar"), "utf8")).toBe("one");
  });
});

describe("DirectoryStore files", () => {
  it("overwrites an existing file", async () => {
    await store.putFile("index/work/wire", encodeUtf8("one"));
    await store.putFile("index/work/wire", encodeUtf8("two"));
    expect(await readFile(join(root, "index/work/wire"), "utf8")).toBe("two");
  });

  it("reports whether a key exists", async () => {
    await store.putFile("config.json", encodeUtf8("{}"));
    expect([await store.has("config.json"), await store.has("missing")]).toEqual([true, false]);
  });

  it("reads the bytes of a key", async () => {
    await store.putFile("config.json", encodeUtf8("{}"));
    expect(await store.get("config.json")).toEqual(encodeUtf8("{}"));
  });

  it("returns undefined for a missing key", async () => {
    expect(await store.get("missing/file")).toBeUndefined();
  });

  it("says a directory is not a file", async () => {
    await store.putFile("index/work/wire", encodeUtf8("x"));
    expect(await store.has("index/work")).toBe(false);
  });
});

describe("DirectoryStore keys", () => {
  it.each(["../escape", "a/../../escape", "/absolute", "a//b", "", "a/./b"])("refuses the key %j", async (key) => {
    await expect(store.putFile(key, encodeUtf8("x"))).rejects.toThrow("invalid store key");
  });
});
