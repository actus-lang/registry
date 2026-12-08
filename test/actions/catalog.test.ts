import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { catalogFromEnvironment } from "../../src/actions/catalog/environment.js";
import { runCatalogAction } from "../../src/actions/catalog/run.js";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { DirectoryStore } from "../../src/stores/index.js";
import { FULL_NAME, yankPullRequest } from "../fixtures.js";
import { RecordingStore } from "../recording-store.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

async function catalogOf(store: DirectoryStore): Promise<{ version: number; packages: { name: string; versions: string[] }[] }> {
  const bytes = await store.get("search.json");
  return JSON.parse(new TextDecoder().decode(bytes)) as { version: number; packages: { name: string; versions: string[] }[] };
}

/** REQ ADR-0144 [S2] [S3], ADR-0145 [Y4]: the catalog action writes search.json after an index change, a yank included. */
describe("runCatalogAction", () => {
  it("writes search.json to every store, and nothing else", async () => {
    const { head } = yankPullRequest(false);
    const plain = [new DirectoryStore(root.at("a")), new DirectoryStore(root.at("b"))];
    const recorders = plain.map((store) => new RecordingStore(store));
    const result = await runCatalogAction({
      afterDirectory: await writeTree(root.at("after"), head),
      stores: recorders.map((store, position) => ({ name: position === 0 ? "first" : "second", store })),
    });
    expect(result.passed).toBe(true);
    expect(recorders.map((recorder) => recorder.writes)).toEqual([["file search.json"], ["file search.json"]]);
    expect((await catalogOf(plain[1] as DirectoryStore)).packages.map((entry) => [entry.name, entry.versions])).toEqual([[FULL_NAME, ["1.0.0", "1.1.0"]]]);
    expect(result.outputs).toEqual({ packages: "1" });
  });

  it("after a yank, the version leaves versions; after taking it back, it returns", async () => {
    const store = new DirectoryStore(root.at("store"));
    const yanked = await runCatalogAction({ afterDirectory: await writeTree(root.at("yanked"), yankPullRequest(true).head), stores: [{ name: "main", store }] });
    expect(yanked.passed).toBe(true);
    expect((await catalogOf(store)).packages[0]?.versions).toEqual(["1.1.0"]);
    await runCatalogAction({ afterDirectory: await writeTree(root.at("back"), yankPullRequest(false).head), stores: [{ name: "main", store }] });
    expect((await catalogOf(store)).packages[0]?.versions).toEqual(["1.0.0", "1.1.0"]);
  });

  it("replaces the catalog that was there", async () => {
    const store = new DirectoryStore(root.at("store"));
    await store.putFile("search.json", encodeUtf8("old"));
    await runCatalogAction({ afterDirectory: await writeTree(root.at("after"), yankPullRequest(false).head), stores: [{ name: "main", store }] });
    expect((await catalogOf(store)).version).toBe(1);
  });
});

describe("catalogFromEnvironment", () => {
  it("builds the stores of stores.json and writes the catalog", async () => {
    const stores = JSON.stringify({ stores: [{ name: "main", kind: "directory", path: root.at("store") }] });
    const after = await writeTree(root.at("after"), { ...yankPullRequest(false).head, "stores.json": stores });
    expect((await catalogFromEnvironment({ INPUT_AFTER: after })).passed).toBe(true);
    expect(JSON.parse(await readFile(root.at("store", "search.json"), "utf8"))).toMatchObject({ version: 1 });
  });

  it("names the credential variable of an S3 store that has none", async () => {
    const stores = JSON.stringify({ stores: [{ name: "r2", kind: "s3", endpoint: "https://example.invalid", bucket: "b" }] });
    const after = await writeTree(root.at("after"), { ...yankPullRequest(false).head, "stores.json": stores });
    await expect(catalogFromEnvironment({ INPUT_AFTER: after })).rejects.toThrow("REGISTRY_STORE_R2_ACCESS_KEY_ID");
  });
});
