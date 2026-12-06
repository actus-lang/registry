import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { uploadFromEnvironment } from "../../src/actions/upload/environment.js";
import { runUploadAction } from "../../src/actions/upload/run.js";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { DirectoryStore } from "../../src/stores/index.js";
import { RecordingStore } from "../recording-store.js";
import { ARCHIVE_BYTES, ARCHIVE_KEY, appendedVersion } from "../upload/upload-fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

async function setup(archive: Uint8Array | null = ARCHIVE_BYTES) {
  const { before, after } = appendedVersion();
  const store = new RecordingStore(new DirectoryStore(root.at("store")));
  if (archive !== null) {
    await mkdir(root.at("archives", "work", "wire"), { recursive: true });
    await writeFile(root.at("archives", ARCHIVE_KEY), archive);
  }
  return {
    store,
    options: {
      beforeDirectory: await writeTree(root.at("before"), before),
      afterDirectory: await writeTree(root.at("after"), after),
      archivesDirectory: root.at("archives"),
      stores: [{ name: "main", store }],
    },
  };
}

describe("runUploadAction", () => {
  it("writes the archive, then the index and names files, then config.json", async () => {
    const { store, options } = await setup();
    const result = await runUploadAction(options);
    expect(result.passed).toBe(true);
    expect(store.writes).toEqual([`archive ${ARCHIVE_KEY}`, "file index/work/wire", "file owners/work", "file config.json"]);
    expect(result.outputs).toEqual({ written: "4" });
    expect(result.summary).toContain(`| main | ${ARCHIVE_KEY} | written |`);
  });

  it("refuses an archive that is not the one of the merged line, and writes nothing", async () => {
    const { store, options } = await setup(encodeUtf8("tampered"));
    await expect(runUploadAction(options)).rejects.toThrow("the index line says");
    expect(store.writes).toEqual([]);
  });

  it("refuses when the artifact has no archive for the version, and writes nothing", async () => {
    const { store, options } = await setup(null);
    await expect(runUploadAction(options)).rejects.toThrow(`no archive was built for work/wire 1.1.0 (key ${ARCHIVE_KEY})`);
    expect(store.writes).toEqual([]);
  });

  it("refuses an archive that is a symbolic link", async () => {
    const { store, options } = await setup(null);
    await mkdir(root.at("archives", "work", "wire"), { recursive: true });
    await writeFile(root.at("elsewhere.tar"), ARCHIVE_BYTES);
    await symlink(root.at("elsewhere.tar"), root.at("archives", ARCHIVE_KEY));
    await expect(runUploadAction(options)).rejects.toThrow("is a symbolic link");
    expect(store.writes).toEqual([]);
  });
});

describe("uploadFromEnvironment", () => {
  async function environment(stores: string) {
    const { before, after } = appendedVersion();
    await mkdir(root.at("archives", "work", "wire"), { recursive: true });
    await writeFile(root.at("archives", ARCHIVE_KEY), ARCHIVE_BYTES);
    return {
      INPUT_BEFORE: await writeTree(root.at("before"), before),
      INPUT_AFTER: await writeTree(root.at("after"), new Map([...after, ["stores.json", encodeUtf8(stores)]])),
      INPUT_ARCHIVES: root.at("archives"),
    };
  }

  it("builds the stores of stores.json and uploads", async () => {
    const env = await environment(JSON.stringify({ stores: [{ name: "main", kind: "directory", path: root.at("store") }] }));
    expect((await uploadFromEnvironment(env)).passed).toBe(true);
    expect(new Uint8Array(await readFile(root.at("store", ARCHIVE_KEY)))).toEqual(ARCHIVE_BYTES);
  });

  it("names the credential variable of an S3 store that has none", async () => {
    const stores = JSON.stringify({ stores: [{ name: "r2", kind: "s3", endpoint: "https://example.invalid", bucket: "b" }] });
    await expect(uploadFromEnvironment(await environment(stores))).rejects.toThrow("REGISTRY_STORE_R2_ACCESS_KEY_ID");
  });

  it("refuses a stores.json that does not parse", async () => {
    await expect(uploadFromEnvironment(await environment("{}"))).rejects.toThrow("stores.json must be");
  });
});
