import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DirectoryStore } from "../../src/stores/index.js";
import { treeOf } from "../../src/publication/index.js";
import { planUpload, runUpload } from "../../src/upload/index.js";
import { FULL_NAME, indexLineText, secondVersion, yankPullRequest } from "../fixtures.js";
import { RecordingStore } from "../recording-store.js";
import { CONFIG_JSON } from "./upload-fixtures.js";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-yank-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const trees = (scenario = yankPullRequest()) => ({ before: treeOf(scenario.base), after: treeOf(scenario.head) });

/** REQ ADR-0145 [Y4]: an index change with no new version uploads no archive. */
describe("planUpload for a yank", () => {
  it("plans no publication, and names the yanked version", () => {
    const { before, after } = trees();
    const plan = planUpload(before, after);
    expect(plan.publications).toEqual([]);
    expect(plan.yanks).toEqual([{ owner: "work", name: "wire", version: "1.0.0", yanked: true, indexPath: `index/${FULL_NAME}` }]);
  });

  it("plans the taking back of a yank", () => {
    const scenario = yankPullRequest(false);
    scenario.base[`index/${FULL_NAME}`] = scenario.base[`index/${FULL_NAME}`]?.replace('"yanked":false', '"yanked":true') ?? "";
    const { before, after } = trees(scenario);
    expect(planUpload(before, after).yanks).toMatchObject([{ version: "1.0.0", yanked: false }]);
  });

  it("still throws when a line changes yanked and another key", () => {
    const scenario = yankPullRequest();
    scenario.head[`index/${FULL_NAME}`] = `${indexLineText("1.0.0", { yanked: true, runtime: "std" })}\n${indexLineText("1.1.0")}\n`;
    expect(() => planUpload(treeOf(scenario.base), treeOf(scenario.head))).toThrow("not changed by appending");
  });

  it("plans an ordinary publication with no yank", () => {
    const { base, head } = secondVersion();
    expect(planUpload(treeOf(base), treeOf(head)).yanks).toEqual([]);
  });
});

describe("runUpload for a yank", () => {
  it("uploads no archive: it writes the changed index file and config.json only, and the index file has the new value", async () => {
    const { before, after } = trees();
    const inner = new DirectoryStore(join(root, "store"));
    const store = new RecordingStore(inner);
    const report = await runUpload({ plan: planUpload(before, after), archives: new Map(), stores: [{ name: "main", store }], afterTree: after, configJson: CONFIG_JSON });
    expect(store.writes).toEqual([`file index/${FULL_NAME}`, "file config.json"]);
    expect(report.writes.every((write) => write.outcome === "written")).toBe(true);
    expect(new TextDecoder().decode(await inner.get(`index/${FULL_NAME}`))).toContain('"yanked":true');
  });
});
