import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeUtf8 } from "../bytes/index.js";
import { archiveKey, parseIndexLine, parseRegistryConfig } from "../index/index.js";
import type { Rebuilder, RebuildRequest, RebuildResult } from "../verify/index.js";
import { type Environment, childEnvironment } from "./child-environment.js";
import { ExecProcessRunner, type ProcessRunner } from "./process-runner.js";

export interface ProcessRebuilderOptions {
  /** The pinned `actus` binary of the registry compiler (ADR-0142 [O15]). */
  readonly actusBinary: string;
  /** A checkout of registry-index at the base commit: the registry the build publishes against. */
  readonly baseIndexDirectory: string;
  /** A directory for the clones and the output; a rebuild makes its own subdirectory in it. */
  readonly workRoot: string;
  /** The environment the children inherit from; `process.env` when absent. */
  readonly environment?: Environment;
  readonly runner?: ProcessRunner;
}

const COMMIT = /^[0-9a-f]{40}$/;
const GIT_SETTINGS = ["-c", "core.autocrlf=false"] as const;

/**
 * Builds a version again from public source (ADR-0142 [O11]): clones the repository, checks out
 * the recorded commit, and runs `actus publish --package` with the pinned compiler against the
 * base checkout of the index. Its files stay in `workRoot` until `dispose` removes them.
 */
export class ProcessRebuilder implements Rebuilder {
  private readonly runner: ProcessRunner;
  private readonly environment: Environment;
  private readonly workDirectories: string[] = [];

  constructor(private readonly options: ProcessRebuilderOptions) {
    this.runner = options.runner ?? new ExecProcessRunner();
    this.environment = options.environment ?? process.env;
  }

  /** The files of the build: the index line, the provenance, and the archive's path in the output directory. */
  async rebuild(request: RebuildRequest): Promise<RebuildResult> {
    const sourceDirectory = this.checkSafe(request);
    await mkdir(this.options.workRoot, { recursive: true });
    const work = await mkdtemp(join(this.options.workRoot, "rebuild-"));
    this.workDirectories.push(work);
    const clone = join(work, "repository");
    const output = join(work, "out");
    await this.checkout(request, clone);
    await this.publish(request, join(clone, sourceDirectory), output);
    return this.readOutput(request, output);
  }

  /** Removes every directory this rebuilder created. The archives it returned are gone after this. */
  async dispose(): Promise<void> {
    const directories = this.workDirectories.splice(0);
    await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
  }

  private checkSafe(request: RebuildRequest): string {
    if (!COMMIT.test(request.commit)) throw new Error(`"${request.commit}" is not a full commit id`);
    if (request.repository.startsWith("-")) throw new Error(`"${request.repository}" is not a repository URL`);
    const parts = request.directory === "" ? [] : request.directory.split("/");
    if (parts.some((part) => part === "" || part === "." || part === "..")) {
      throw new Error(`"${request.directory}" is not a directory inside the repository`);
    }
    return request.directory;
  }

  private async checkout(request: RebuildRequest, clone: string): Promise<void> {
    const cwd = this.options.workRoot;
    const url = `${request.repository}.git`;
    const cloneArguments = [...GIT_SETTINGS, "-c", "core.symlinks=false", "clone", "--quiet", "--no-checkout", "--filter=blob:none", "--", url, clone];
    await this.git("git clone", cloneArguments, cwd);
    await this.git("git checkout", [...GIT_SETTINGS, "checkout", "--quiet", "--detach", request.commit], clone);
    const head = (await this.git("git rev-parse", [...GIT_SETTINGS, "rev-parse", "HEAD"], clone)).trim();
    if (head !== request.commit) throw new Error(`git checkout left HEAD at ${head}, not ${request.commit}`);
  }

  private git(label: string, args: readonly string[], cwd: string): Promise<string> {
    return this.runner.run({ file: "git", args, cwd, env: childEnvironment(this.environment), label });
  }

  private async publish(request: RebuildRequest, packageDirectory: string, output: string): Promise<void> {
    const base = pathToFileURL(resolve(this.options.baseIndexDirectory)).href;
    const args = ["publish", "--package", request.package, "--to", base, "--out", output];
    const env = childEnvironment(this.environment, { ACTUS_HOME: join(output, "..", "actus-home") });
    await this.runner.run({ file: this.options.actusBinary, args, cwd: packageDirectory, env, label: "actus publish" });
  }

  /**
   * Reads what `actus publish --package` wrote below `output`: the last line of
   * `index/<owner>/<name>`, `provenance/<owner>/<name>/<version>.json` of that line's version, and
   * the archive at the path the `dl` template of the base index's `config.json` names below the
   * base URL (the compiler's rule, `archiveKey`); it throws when that file is missing.
   */
  private async readOutput(request: RebuildRequest, output: string): Promise<RebuildResult> {
    const [owner = "", name = ""] = request.package.split("/");
    const indexText = await readText(join(output, "index", owner, name));
    const indexLine = indexText.split("\n").filter((line) => line.trim() !== "").at(-1);
    if (indexLine === undefined) throw new Error(`actus publish wrote an empty index file for ${request.package}`);
    const line = parseIndexLine(indexLine);
    if (!line.ok) throw new Error(`actus publish wrote an index line that does not parse: ${line.message}`);
    const provenance = await readText(join(output, "provenance", owner, name, `${line.value.version}.json`));
    const archivePath = await this.archivePathOf(output, { owner, name, version: line.value.version });
    return { indexLine, provenance, archivePath };
  }

  private async archivePathOf(output: string, coordinates: { owner: string; name: string; version: string }): Promise<string> {
    const config = parseRegistryConfig(await readFile(join(this.options.baseIndexDirectory, "config.json")));
    if (!config.ok) throw new Error(config.message);
    const base = pathToFileURL(resolve(this.options.baseIndexDirectory)).href;
    const key = archiveKey(config.value.dl, coordinates, base);
    const archivePath = resolve(output, ...key.split("/"));
    if (!archivePath.startsWith(resolve(output) + sep) || !(await stat(archivePath).then((entry) => entry.isFile(), () => false))) {
      throw new Error(`actus publish wrote no archive at ${key}`);
    }
    return archivePath;
  }
}

async function readText(path: string): Promise<string> {
  const text = decodeUtf8(new Uint8Array(await readFile(path)));
  if (text === undefined) throw new Error(`${path} is not valid UTF-8`);
  return text;
}
