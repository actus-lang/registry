import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExecProcessRunner, ProcessRebuilder, childEnvironment, type ProcessCommand, type ProcessRunner } from "../../src/rebuild/index.js";
import type { RebuildRequest } from "../../src/verify/index.js";
import { COMMIT, indexLineText, provenanceText } from "../fixtures.js";

const REQUEST: RebuildRequest = {
  repository: "https://github.com/work/wire",
  commit: COMMIT,
  directory: "libs/wire",
  package: "work/wire",
  version: "1.0.0",
};

/** Records every command and answers like git and actus would, writing the publish output. */
class FakeRunner implements ProcessRunner {
  readonly commands: ProcessCommand[] = [];
  head = COMMIT;
  writeArchive = true;

  async run(command: ProcessCommand): Promise<string> {
    this.commands.push(command);
    if (command.label === "git rev-parse") return `${this.head}\n`;
    if (command.label === "actus publish") await this.writePublication(command);
    return "";
  }

  private async writePublication(command: ProcessCommand): Promise<void> {
    const output = command.args[command.args.indexOf("--out") + 1] ?? "";
    await mkdir(join(output, "index/work"), { recursive: true });
    await mkdir(join(output, "provenance/work/wire"), { recursive: true });
    await writeFile(join(output, "index/work/wire"), `${indexLineText("0.9.0")}\n${indexLineText("1.0.0")}\n`);
    await writeFile(join(output, "provenance/work/wire/1.0.0.json"), provenanceText("1.0.0", "libs/wire"));
    if (this.writeArchive) {
      await mkdir(join(output, "wire/1.0.0"), { recursive: true });
      await writeFile(join(output, "wire/1.0.0/work.tar"), "tar");
    }
  }
}

let root = "";
let baseIndex = "";
let runner: FakeRunner;

function rebuilder(environment: Record<string, string> = { PATH: "/usr/bin" }): ProcessRebuilder {
  return new ProcessRebuilder({
    actusBinary: "/opt/actus",
    baseIndexDirectory: baseIndex,
    workRoot: join(root, "work"),
    environment,
    runner,
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "registry-rebuild-"));
  baseIndex = join(root, "index");
  await mkdir(baseIndex);
  // The archive of work/wire 1.0.0 is below the base URL at wire/1.0.0/work.tar (the compiler's rule).
  const dl = `${pathToFileURL(baseIndex).href}/{name}/{version}/{owner}.tar`;
  await writeFile(join(baseIndex, "config.json"), JSON.stringify({ dl }));
  runner = new FakeRunner();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("ProcessRebuilder commands", () => {
  it("clones without checkout, checks out the commit detached and verifies HEAD", async () => {
    await rebuilder().rebuild(REQUEST);
    const [clone, checkout, head] = runner.commands;
    const target = clone?.args.at(-1) ?? "";
    expect(clone?.file).toBe("git");
    expect(clone?.args).toEqual([
      "-c", "core.autocrlf=false", "-c", "core.symlinks=false",
      "clone", "--quiet", "--no-checkout", "--filter=blob:none", "--", "https://github.com/work/wire.git", target,
    ]);
    expect(checkout?.args).toEqual(["-c", "core.autocrlf=false", "checkout", "--quiet", "--detach", COMMIT]);
    expect(checkout?.cwd).toBe(target);
    expect(head?.args).toEqual(["-c", "core.autocrlf=false", "rev-parse", "HEAD"]);
  });

  it("runs actus publish in the package directory with the base index and an output outside the clone", async () => {
    await rebuilder().rebuild(REQUEST);
    const clone = runner.commands[0]?.args.at(-1) ?? "";
    const publish = runner.commands[3];
    const output = publish?.args.at(-1) ?? "";
    expect(publish?.file).toBe("/opt/actus");
    expect(publish?.args).toEqual(["publish", "--package", "work/wire", "--to", pathToFileURL(baseIndex).href, "--out", output]);
    expect(publish?.cwd).toBe(join(clone, "libs/wire"));
    expect(output.startsWith(`${clone}/`) || output === clone).toBe(false);
    expect(dirname(output)).toBe(dirname(clone));
  });

  it("runs at the repository root when the directory is empty", async () => {
    await rebuilder().rebuild({ ...REQUEST, directory: "" });
    const clone = runner.commands[0]?.args.at(-1) ?? "";
    expect(runner.commands[3]?.cwd).toBe(clone);
  });

  it("removes every GIT_ variable, turns prompts off and keeps the rest", async () => {
    await rebuilder({ PATH: "/usr/bin", HOME: "/home/x", GIT_DIR: "/evil", GIT_SSH_COMMAND: "x", GIT_TERMINAL_PROMPT: "1" }).rebuild(REQUEST);
    for (const command of runner.commands) {
      expect(command.env["GIT_DIR"]).toBeUndefined();
      expect(command.env["GIT_SSH_COMMAND"]).toBeUndefined();
      expect(command.env["GIT_TERMINAL_PROMPT"]).toBe("0");
      expect(command.env["PATH"]).toBe("/usr/bin");
    }
  });

  it("gives actus its own ACTUS_HOME inside the work directory", async () => {
    await rebuilder().rebuild(REQUEST);
    const publish = runner.commands[3];
    expect(publish?.env["ACTUS_HOME"]?.startsWith(join(root, "work"))).toBe(true);
  });
});

describe("ProcessRebuilder result", () => {
  it("returns the last index line, the provenance and the archive path", async () => {
    const result = await rebuilder().rebuild(REQUEST);
    expect(result.indexLine).toBe(indexLineText("1.0.0"));
    expect(result.provenance).toBe(provenanceText("1.0.0", "libs/wire"));
    expect(await readFile(result.archivePath, "utf8")).toBe("tar");
  });

  it("throws when the build wrote no archive at the path of the dl template", async () => {
    runner.writeArchive = false;
    await expect(rebuilder().rebuild(REQUEST)).rejects.toThrow("wrote no archive at wire/1.0.0/work.tar");
  });

  it("removes its work directories on dispose", async () => {
    const subject = rebuilder();
    const result = await subject.rebuild(REQUEST);
    await subject.dispose();
    await expect(stat(result.archivePath)).rejects.toThrow();
  });
});

describe("ProcessRebuilder failures", () => {
  it("throws when HEAD is not the commit", async () => {
    runner.head = "c".repeat(40);
    await expect(rebuilder().rebuild(REQUEST)).rejects.toThrow(`not ${COMMIT}`);
  });

  it("passes a failing child's message on", async () => {
    const failing: ProcessRunner = { run: (command) => Promise.reject(new Error(`${command.label} failed: boom`)) };
    const subject = new ProcessRebuilder({ actusBinary: "/opt/actus", baseIndexDirectory: baseIndex, workRoot: join(root, "w"), runner: failing });
    await expect(subject.rebuild(REQUEST)).rejects.toThrow("git clone failed: boom");
  });

  it.each([
    ["a short commit", { commit: "abc123" }],
    ["a commit that is an option", { commit: "--upload-pack=x" }],
    ["a repository that is an option", { repository: "--upload-pack=x" }],
    ["a directory that leaves the repository", { directory: "../x" }],
    ["a directory with an empty part", { directory: "a//b" }],
  ])("refuses %s before running anything", async (_label, change) => {
    await expect(rebuilder().rebuild({ ...REQUEST, ...change })).rejects.toThrow();
    expect(runner.commands).toHaveLength(0);
  });
});

describe("ExecProcessRunner", () => {
  it("names the command and the stderr of a failing child", async () => {
    const command = { file: process.execPath, args: ["-e", "console.error('boom'); process.exit(3)"], cwd: root, env: {}, label: "node probe" };
    await expect(new ExecProcessRunner().run(command)).rejects.toThrow("node probe failed: boom");
  });

  it("returns stdout and runs with exactly the environment given, without a shell", async () => {
    const script = "process.stdout.write(String(process.env.ONLY) + '|' + String(process.env.HOME))";
    const command = { file: process.execPath, args: ["-e", script], cwd: root, env: { ONLY: "yes $HOME" }, label: "node probe" };
    expect(await new ExecProcessRunner().run(command)).toBe("yes $HOME|undefined");
  });
});

describe("childEnvironment", () => {
  it("drops GIT_ names and undefined values and sets GIT_TERMINAL_PROMPT=0", () => {
    expect(childEnvironment({ A: "1", GIT_X: "2", B: undefined })).toEqual({ A: "1", GIT_TERMINAL_PROMPT: "0" });
  });
});
