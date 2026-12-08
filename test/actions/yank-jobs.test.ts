import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runRebuildAction } from "../../src/actions/rebuild/run.js";
import { runUploadAction } from "../../src/actions/upload/run.js";
import { DirectoryStore } from "../../src/stores/index.js";
import { FakeRebuilder } from "../../src/verify/index.js";
import { FULL_NAME, yankPullRequest } from "../fixtures.js";
import { RecordingStore } from "../recording-store.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

async function directories() {
  const { base, head } = yankPullRequest();
  return { before: await writeTree(root.at("before"), base), after: await writeTree(root.at("after"), head) };
}

/** REQ ADR-0145 [Y4]: the jobs after a merge that only yanks a version. */
describe("the jobs of a push that only yanks a version", () => {
  it("rebuild builds nothing and passes, and says the push published no version", async () => {
    const { before, after } = await directories();
    const rebuilder = new FakeRebuilder(new Error("a yank builds nothing"));
    const result = await runRebuildAction({ beforeDirectory: before, afterDirectory: after, outDirectory: root.at("out"), rebuilder });
    expect(result.passed).toBe(true);
    expect(rebuilder.calls).toEqual([]);
    expect(result.summary).toContain("published no version");
  });

  it("upload writes the changed index file and config.json, and no archive", async () => {
    const { before, after } = await directories();
    const inner = new DirectoryStore(root.at("store"));
    const store = new RecordingStore(inner);
    const result = await runUploadAction({ beforeDirectory: before, afterDirectory: after, archivesDirectory: root.at("archives"), stores: [{ name: "main", store }] });
    expect(result.passed).toBe(true);
    expect(store.writes).toEqual([`file index/${FULL_NAME}`, "file config.json"]);
    expect(await readFile(root.at("store", "index", "work", "wire"), "utf8")).toContain('"version":"1.0.0"');
    expect(await readFile(root.at("store", "index", "work", "wire"), "utf8")).toContain('"yanked":true');
  });
});
