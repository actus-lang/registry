import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodeUtf8, sha256Checksum } from "../../src/bytes/index.js";
import { copyArchives } from "../../src/copy/index.js";
import { treeOf } from "../../src/publication/index.js";
import { DirectoryStore } from "../../src/stores/index.js";
import { FULL_NAME, indexLineText } from "../fixtures.js";
import { RecordingStore } from "../recording-store.js";
import { CONFIG_JSON } from "../upload/upload-fixtures.js";

const ONE = encodeUtf8("archive one");
const TWO = encodeUtf8("archive two");
const KEY_ONE = "work/wire/1.0.0.tar";
const KEY_TWO = "work/wire/1.1.0.tar";

let root = "";
let source: DirectoryStore;
let target: DirectoryStore;
let recorder: RecordingStore;

const indexTree = treeOf({
  [`index/${FULL_NAME}`]: `${indexLineText("1.0.0", { sha256: sha256Checksum(ONE) })}\n${indexLineText("1.1.0", { sha256: sha256Checksum(TWO) })}\n`,
});

function copy() {
  return copyArchives({ indexTree, source, target: recorder, config: CONFIG_JSON });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-copy-"));
  source = new DirectoryStore(join(root, "source"));
  target = new DirectoryStore(join(root, "target"));
  recorder = new RecordingStore(target);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("copyArchives", () => {
  it("copies every archive the target lacks", async () => {
    await source.putArchive(KEY_ONE, ONE);
    await source.putArchive(KEY_TWO, TWO);
    expect(await copy()).toEqual({ copied: [KEY_ONE, KEY_TWO], alreadyPresent: [], failed: [] });
    expect(await target.get(KEY_TWO)).toEqual(TWO);
  });

  it("leaves an archive the target has alone", async () => {
    await source.putArchive(KEY_ONE, ONE);
    await source.putArchive(KEY_TWO, TWO);
    await target.putArchive(KEY_ONE, ONE);
    const report = await copy();
    expect([report.copied, report.alreadyPresent]).toEqual([[KEY_TWO], [KEY_ONE]]);
    expect(recorder.writes).toEqual([`archive ${KEY_TWO}`]);
  });

  it("reports an archive the source lacks and goes on", async () => {
    await source.putArchive(KEY_TWO, TWO);
    const report = await copy();
    expect(report.copied).toEqual([KEY_TWO]);
    expect(report.failed).toEqual([{ key: KEY_ONE, reason: "the source store has no such archive" }]);
  });

  it("does not write bytes whose sha256 is not the line's", async () => {
    await source.putArchive(KEY_ONE, encodeUtf8("corrupt"));
    await source.putArchive(KEY_TWO, TWO);
    const report = await copy();
    expect(report.failed.map((failure) => failure.key)).toEqual([KEY_ONE]);
    expect(report.failed[0]?.reason).toContain("the index line says");
    expect(await target.has(KEY_ONE)).toBe(false);
  });

  it("reports an index file that does not parse", async () => {
    const broken = treeOf({ [`index/${FULL_NAME}`]: "not json\n" });
    const report = await copyArchives({ indexTree: broken, source, target, config: CONFIG_JSON });
    expect(report.failed.map((failure) => failure.key)).toEqual([`index/${FULL_NAME}`]);
  });

  it("throws on a config.json it cannot use", async () => {
    await expect(copyArchives({ indexTree, source, target, config: encodeUtf8("{}") })).rejects.toThrow('no "dl"');
  });
});
