import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyFromEnvironment } from "../../src/actions/copy/environment.js";
import { runCopyAction } from "../../src/actions/copy/run.js";
import { encodeUtf8, sha256Checksum } from "../../src/bytes/index.js";
import { DirectoryStore } from "../../src/stores/index.js";
import { FULL_NAME, REPOSITORY_FILES, indexLineText } from "../fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const ARCHIVE = encodeUtf8("archive one");
const KEY = "work/wire/1.0.0.tar";
const STORES = (): string =>
  JSON.stringify({
    stores: [
      { name: "main", kind: "directory", path: root.at("main") },
      { name: "backup", kind: "directory", path: root.at("backup") },
      { name: "r2", kind: "s3", endpoint: "https://example.invalid", bucket: "b" },
    ],
  });

async function indexDirectory(): Promise<string> {
  return writeTree(root.at("index"), {
    "config.json": REPOSITORY_FILES["config.json"] ?? "",
    "stores.json": STORES(),
    [`index/${FULL_NAME}`]: `${indexLineText("1.0.0", { sha256: sha256Checksum(ARCHIVE) })}\n`,
  });
}

describe("runCopyAction", () => {
  it("copies the archive to the target and counts it", async () => {
    const source = new DirectoryStore(root.at("main"));
    const target = new DirectoryStore(root.at("backup"));
    await source.putArchive(KEY, ARCHIVE);
    const result = await runCopyAction({ indexDirectory: await indexDirectory(), source: { name: "main", store: source }, target: { name: "backup", store: target } });
    expect(result.passed).toBe(true);
    expect(result.summary).toContain("Copied 1, already present 0, failed 0.");
    expect(await target.get(KEY)).toEqual(ARCHIVE);
  });

  it("fails and lists the archive the source lacks", async () => {
    const source = new DirectoryStore(root.at("main"));
    const target = new DirectoryStore(root.at("backup"));
    const result = await runCopyAction({ indexDirectory: await indexDirectory(), source: { name: "main", store: source }, target: { name: "backup", store: target } });
    expect(result.passed).toBe(false);
    expect(result.summary).toContain(`| ${KEY} | the source store has no such archive |`);
    expect(await target.has(KEY)).toBe(false);
  });
});

describe("copyFromEnvironment", () => {
  it("builds only the two named stores: the S3 store of stores.json needs no credentials", async () => {
    await new DirectoryStore(root.at("main")).putArchive(KEY, ARCHIVE);
    const result = await copyFromEnvironment({ INPUT_INDEX: await indexDirectory(), INPUT_SOURCE: "main", INPUT_TARGET: "backup" });
    expect(result.passed).toBe(true);
    expect(new Uint8Array(await readFile(root.at("backup", KEY)))).toEqual(ARCHIVE);
  });

  it("refuses the same store as source and target", async () => {
    const env = { INPUT_INDEX: await indexDirectory(), INPUT_SOURCE: "main", INPUT_TARGET: "main" };
    await expect(copyFromEnvironment(env)).rejects.toThrow("the same store");
  });

  it("refuses a store name that stores.json lacks", async () => {
    const env = { INPUT_INDEX: await indexDirectory(), INPUT_SOURCE: "main", INPUT_TARGET: "nowhere" };
    await expect(copyFromEnvironment(env)).rejects.toThrow('no store named "nowhere"');
  });

  it("names the credential variable when an S3 store is chosen without credentials", async () => {
    const env = { INPUT_INDEX: await indexDirectory(), INPUT_SOURCE: "main", INPUT_TARGET: "r2" };
    await expect(copyFromEnvironment(env)).rejects.toThrow("REGISTRY_STORE_R2_ACCESS_KEY_ID");
  });
});
