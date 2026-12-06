import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { buildStores, parseStoresConfig } from "../../src/stores/index.js";
import { DirectoryStore, S3Store } from "../../src/stores/index.js";

const R2 = { name: "r2", kind: "s3", endpoint: "https://acct.r2.cloudflarestorage.com", bucket: "actus-packages" };
const parse = (json: unknown) => parseStoresConfig(encodeUtf8(typeof json === "string" ? json : JSON.stringify(json)));

describe("parseStoresConfig", () => {
  it("accepts the exact form of the registry", () => {
    const result = parse({ stores: [R2] });
    expect(result).toEqual({ ok: true, value: [R2] });
  });

  it("accepts a directory store", () => {
    expect(parse({ stores: [{ name: "local", kind: "directory", path: "/tmp/x" }] }).ok).toBe(true);
  });

  it.each([
    ["not JSON", "{"],
    ["no stores key", {}],
    ["an empty list", { stores: [] }],
    ["an extra top-level key", { stores: [R2], more: 1 }],
    ["an unknown kind", { stores: [{ name: "x", kind: "ftp" }] }],
    ["an s3 entry with an extra key", { stores: [{ ...R2, region: "auto" }] }],
    ["an http endpoint", { stores: [{ ...R2, endpoint: "http://insecure" }] }],
    ["an upper case name", { stores: [{ ...R2, name: "R2" }] }],
    ["a duplicate name", { stores: [R2, R2] }],
    ["a directory without path", { stores: [{ name: "d", kind: "directory" }] }],
  ])("refuses %s", (_label, json) => {
    expect(parse(json).ok).toBe(false);
  });

  it("names the duplicate store", () => {
    const result = parse({ stores: [R2, R2] });
    expect(result.ok ? "" : result.message).toContain('"r2" appears twice');
  });
});

describe("buildStores", () => {
  const env = { REGISTRY_STORE_R2_ACCESS_KEY_ID: "id", REGISTRY_STORE_R2_SECRET_ACCESS_KEY: "key" };
  const configs = [R2 as never];

  it("builds an S3 store from the environment", () => {
    const [named] = buildStores(configs, env, fetch);
    expect(named?.name).toBe("r2");
    expect(named?.store).toBeInstanceOf(S3Store);
  });

  it("builds a directory store without credentials", () => {
    const [named] = buildStores([{ name: "local", kind: "directory", path: "/tmp/x" }], {}, fetch);
    expect(named?.store).toBeInstanceOf(DirectoryStore);
  });

  it("throws naming the missing access key variable", () => {
    expect(() => buildStores(configs, { REGISTRY_STORE_R2_SECRET_ACCESS_KEY: "key" }, fetch)).toThrow("REGISTRY_STORE_R2_ACCESS_KEY_ID");
  });

  it("throws naming the missing secret variable, and treats an empty value as missing", () => {
    expect(() => buildStores(configs, { ...env, REGISTRY_STORE_R2_SECRET_ACCESS_KEY: "" }, fetch)).toThrow(
      "REGISTRY_STORE_R2_SECRET_ACCESS_KEY",
    );
  });

  it("maps hyphens of the name to underscores", () => {
    const hyphenated = [{ ...R2, name: "b2-backup" } as never];
    expect(() => buildStores(hyphenated, {}, fetch)).toThrow("REGISTRY_STORE_B2_BACKUP_ACCESS_KEY_ID");
  });
});
