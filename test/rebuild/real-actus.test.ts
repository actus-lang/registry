import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseIndexLine } from "../../src/index/index.js";
import { ProcessRebuilder, childEnvironment } from "../../src/rebuild/index.js";

/**
 * Runs the real `git` and the real `actus publish --package`. It runs only when ACTUS_BIN names an
 * actus binary that supports `publish --package` with provenance; otherwise it is skipped (NOT RUN).
 */
const ACTUS_BIN = process.env["ACTUS_BIN"];
const run = promisify(execFile);

const FRAME_VERB =
  '"""Adds two to a value.\n\nInputs: `value` is observed.\nOutputs: the sum.\nErrors: none.\nSide effects: none.\n"""\n' +
  "open verb frame(abs value: Int) -> Int { return value + 2; }\n";

const PACKAGE_FILES: Record<string, string> = {
  "Actus.toml": '[package]\nname = "wire"\nversion = "1.0.0"\nkind = "library"\nrepository = "https://github.com/work/wire"\n',
  "src/lib.act": '"""Re-export the wire module."""\nopen wire;\n',
  "src/wire/wire.act": '"""The wire module."""\nopen frames;\n',
  "src/wire/frames.act": `"""Frame helpers."""\n\n${FRAME_VERB}`,
};

let root = "";

async function git(directory: string, ...args: string[]): Promise<string> {
  const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"];
  const { stdout } = await run("git", [...identity, ...args], { cwd: directory, env: childEnvironment(process.env) });
  return stdout.trim();
}

async function makePackageRepository(): Promise<string> {
  const work = join(root, "source");
  await mkdir(work, { recursive: true });
  await git(work, "init", "--quiet");
  for (const [path, text] of Object.entries(PACKAGE_FILES)) {
    await mkdir(join(work, "libs/wire", path, ".."), { recursive: true });
    await writeFile(join(work, "libs/wire", path), text);
  }
  await git(work, "add", "--all", ".");
  await git(work, "commit", "--quiet", "-m", "package");
  await git(root, "clone", "--quiet", "--bare", work, join(root, "mirror/wire.git"));
  return git(work, "rev-parse", "HEAD");
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-real-actus-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ProcessRebuilder with the real actus", () => {
  it.skipIf(ACTUS_BIN === undefined)("rebuilds a library package from a git repository into an index line, provenance and archive", async () => {
    const commit = await makePackageRepository();
    const baseIndex = join(root, "index");
    await mkdir(baseIndex);
    const dl = `${pathToFileURL(baseIndex).href}/archives/{owner}/{name}/{version}.tar`;
    await writeFile(join(baseIndex, "config.json"), JSON.stringify({ dl }));
    const rebuilder = new ProcessRebuilder({
      actusBinary: ACTUS_BIN ?? "",
      baseIndexDirectory: baseIndex,
      workRoot: join(root, "work"),
    });
    const result = await rebuilder.rebuild({
      repository: pathToFileURL(join(root, "mirror/wire")).href,
      commit,
      directory: "libs/wire",
      package: "work/wire",
      version: "1.0.0",
    });
    const line = parseIndexLine(result.indexLine);
    const archive = await readFile(result.archivePath);
    expect(line.ok && [line.value.name, line.value.version]).toEqual(["work/wire", "1.0.0"]);
    expect(line.ok && line.value.sha256).toBe(`sha256:${createHash("sha256").update(archive).digest("hex")}`);
    expect(JSON.parse(result.provenance)).toEqual({
      commit,
      directory: "libs/wire",
      repository: "https://github.com/work/wire",
      tag: "libs/wire/v1.0.0",
    });
    await rebuilder.dispose();
  }, 120_000);
});
