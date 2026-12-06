import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rebuildFromEnvironment } from "../../src/actions/rebuild/environment.js";
import { runRebuildAction, type RebuildActionOptions } from "../../src/actions/rebuild/run.js";
import { sha256Checksum } from "../../src/bytes/index.js";
import { FakeRebuilder } from "../../src/verify/index.js";
import { COMMIT, REPOSITORY_URL, indexLineText, provenanceText } from "../fixtures.js";
import { ARCHIVE_BYTES, ARCHIVE_KEY, appendedVersion } from "../upload/upload-fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const MERGED_LINE = indexLineText("1.1.0", { sha256: sha256Checksum(ARCHIVE_BYTES) });

async function options(rebuilder: FakeRebuilder, extra: Partial<RebuildActionOptions> = {}): Promise<RebuildActionOptions> {
  const { before, after } = appendedVersion();
  return {
    beforeDirectory: await writeTree(root.at("before"), before),
    afterDirectory: await writeTree(root.at("after"), after),
    outDirectory: root.at("out"),
    rebuilder,
    ...extra,
  };
}

async function builtArchive(bytes = ARCHIVE_BYTES, indexLine = MERGED_LINE): Promise<FakeRebuilder> {
  await mkdir(root.at("built"), { recursive: true });
  await writeFile(root.at("built", "archive.tar"), bytes);
  return new FakeRebuilder({ indexLine, provenance: provenanceText("1.1.0"), archivePath: root.at("built", "archive.tar") });
}

const exists = (path: string) => stat(path).then(() => true, () => false);

describe("runRebuildAction", () => {
  it("rebuilds the new version from its provenance and copies the archive to its key", async () => {
    const rebuilder = await builtArchive();
    const result = await runRebuildAction(await options(rebuilder));
    expect(result.passed).toBe(true);
    expect(rebuilder.calls).toEqual([{ repository: REPOSITORY_URL, commit: COMMIT, directory: "", package: "work/wire", version: "1.1.0" }]);
    expect(new Uint8Array(await readFile(root.at("out", ARCHIVE_KEY)))).toEqual(ARCHIVE_BYTES);
    expect(result.outputs).toEqual({ versions: "work/wire 1.1.0" });
    expect(await readFile(root.at("out", "rebuilt.txt"), "utf8")).toBe("work/wire 1.1.0\n");
    expect(result.summary).toContain("| work/wire 1.1.0 | work/wire/1.1.0.tar |");
  });

  it("fails and writes nothing when the rebuilt index line differs from the merged line", async () => {
    const other = indexLineText("1.1.0", { sha256: sha256Checksum(ARCHIVE_BYTES), compiler: "9.9.9" });
    const result = await runRebuildAction(await options(await builtArchive(ARCHIVE_BYTES, other)));
    expect(result.passed).toBe(false);
    expect(result.lines[0]).toContain("differs from the merged line");
    expect(await exists(root.at("out", ARCHIVE_KEY))).toBe(false);
  });

  it("fails and writes nothing when the archive has another sha256", async () => {
    const tampered = new TextEncoder().encode("not the archive");
    const result = await runRebuildAction(await options(await builtArchive(tampered)));
    expect(result.passed).toBe(false);
    expect(result.lines[0]).toContain("the merged index line says");
    expect(await exists(root.at("out", ARCHIVE_KEY))).toBe(false);
  });

  it("fails when the build itself fails", async () => {
    const result = await runRebuildAction(await options(new FakeRebuilder(new Error("actus publish failed: tests"))));
    expect(result).toMatchObject({ passed: false, lines: ["failed work/wire 1.1.0: actus publish failed: tests"] });
  });

  it("passes and builds nothing when the push published no version", async () => {
    const rebuilder = new FakeRebuilder(new Error("must not run"));
    const { before } = appendedVersion();
    const same = { beforeDirectory: await writeTree(root.at("before"), before), afterDirectory: await writeTree(root.at("after"), before), outDirectory: root.at("out"), rebuilder };
    const result = await runRebuildAction(same);
    expect(result.passed).toBe(true);
    expect(result.summary).toContain("published no version");
    expect(await readFile(root.at("out", "rebuilt.txt"), "utf8")).toBe("");
    expect(rebuilder.calls).toEqual([]);
  });

  it("puts the archive at the key below a base URL", async () => {
    const { before, after } = appendedVersion();
    const config = '{"dl":"https://example.com/registry/pkg/{owner}/{name}/{version}.tar"}\n';
    const result = await runRebuildAction({
      beforeDirectory: await writeTree(root.at("before"), before),
      afterDirectory: await writeTree(root.at("after"), new Map([...after, ["config.json", new TextEncoder().encode(config)]])),
      outDirectory: root.at("out"),
      rebuilder: await builtArchive(),
      baseUrl: "https://example.com/registry",
    });
    expect(result.passed).toBe(true);
    expect(await exists(root.at("out", "pkg", "work", "wire", "1.1.0.tar"))).toBe(true);
  });
});

describe("rebuildFromEnvironment", () => {
  it("reads its inputs; a push with no new version builds nothing, so no compiler is needed", async () => {
    const { before } = appendedVersion();
    const env = {
      INPUT_BEFORE: await writeTree(root.at("before"), before),
      INPUT_AFTER: await writeTree(root.at("after"), before),
      INPUT_ACTUS: root.at("no-actus"),
      INPUT_OUT: root.at("out"),
      "INPUT_WORK-DIR": root.at("work"),
    };
    expect((await rebuildFromEnvironment(env)).passed).toBe(true);
  });

  it("names the missing input", async () => {
    await expect(rebuildFromEnvironment({ INPUT_BEFORE: "/b" })).rejects.toThrow('the input "actus" is required');
  });
});
