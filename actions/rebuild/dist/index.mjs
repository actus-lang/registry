// src/actions/runtime/checkout-tree.ts
import { lstat, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

// src/bytes/bytes.ts
var decoder = new TextDecoder("utf-8", { fatal: true });
var encoder = new TextEncoder();
function decodeUtf8(bytes) {
  try {
    return decoder.decode(bytes);
  } catch {
    return void 0;
  }
}
function bytesEqual(left, right) {
  return left.length === right.length && startsWithBytes(left, right);
}
function startsWithBytes(bytes, prefix) {
  if (prefix.length > bytes.length) return false;
  for (let position = 0; position < prefix.length; position += 1) {
    if (bytes[position] !== prefix[position]) return false;
  }
  return true;
}

// src/bytes/checksum.ts
import { createHash } from "node:crypto";
function sha256Checksum(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

// src/publication/changes.ts
function diffTrees(base, head) {
  const added = [];
  const modified = [];
  const deleted = [];
  for (const [path, content] of head) {
    const before = base.get(path);
    if (before === void 0) added.push(path);
    else if (!bytesEqual(before, content)) modified.push(path);
  }
  for (const path of base.keys()) {
    if (!head.has(path)) deleted.push(path);
  }
  return { added: added.sort(), modified: modified.sort(), deleted: deleted.sort() };
}

// src/finding/finding.ts
function parsed(value) {
  return { ok: true, value };
}
function refused(message) {
  return { ok: false, message };
}

// src/index/archive-key.ts
function archiveKey(dl, archive, baseUrl) {
  const url = dl.replaceAll("{owner}", archive.owner).replaceAll("{name}", archive.name).replaceAll("{version}", archive.version);
  const base = baseUrl?.replace(/\/+$/, "");
  const below = base === void 0 || !url.startsWith(`${base}/`) ? void 0 : url.slice(base.length + 1);
  const relative = below ?? pathOfUrl(url);
  return relative.split("/").filter((part) => part !== "" && part !== "..").join("/");
}
function pathOfUrl(url) {
  const afterScheme = url.split("://")[1] ?? "";
  const slash = afterScheme.indexOf("/");
  return slash < 0 ? "" : afterScheme.slice(slash + 1);
}

// src/index/config.ts
function parseRegistryConfig(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("config.json is not valid UTF-8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("config.json is not JSON");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return refused("config.json must be a JSON object");
  }
  const dl = json["dl"];
  if (typeof dl !== "string") return refused('config.json has no "dl" template');
  const schemeOk = dl.startsWith("https://") || dl.startsWith("file://");
  const placeholdersOk = ["{owner}", "{name}", "{version}"].every((hole) => dl.includes(hole));
  if (!schemeOk || !placeholdersOk) {
    return refused('"dl" must be an https:// or file:// URL with {owner}, {name} and {version}');
  }
  return parsed({ dl });
}

// src/index/syntax.ts
var OWNER_NAME = /^(?!-)(?!.*--)[a-z0-9-]{1,39}(?<!-)$/;
var PACKAGE_NAME = /^[a-z][a-z0-9_]{0,63}$/;
var CHECKSUM = /^sha256:[0-9a-f]{64}$/;
var NUMERIC_IDENTIFIER = "(?:0|[1-9][0-9]*)";
var PRERELEASE_IDENTIFIER = `(?:${NUMERIC_IDENTIFIER}|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)`;
var VERSION = new RegExp(
  `^${NUMERIC_IDENTIFIER}\\.${NUMERIC_IDENTIFIER}\\.${NUMERIC_IDENTIFIER}(?:-${PRERELEASE_IDENTIFIER}(?:\\.${PRERELEASE_IDENTIFIER})*)?$`
);
var GITHUB_ACCOUNT = /^(?!-)(?!.*--)[A-Za-z0-9-]{1,39}(?<!-)$/;
var GITHUB_REPOSITORY = /^[A-Za-z0-9._-]+$/;
var REPOSITORY_PREFIX = "https://github.com/";
function isOwnerName(text) {
  return OWNER_NAME.test(text);
}
function isPackageName(text) {
  return PACKAGE_NAME.test(text);
}
function isVersion(text) {
  return VERSION.test(text);
}
function isChecksum(text) {
  return CHECKSUM.test(text);
}
function parseRepositoryUrl(url) {
  if (!url.startsWith(REPOSITORY_PREFIX)) {
    return refused(`repository must start with ${REPOSITORY_PREFIX}`);
  }
  const parts = url.slice(REPOSITORY_PREFIX.length).split("/");
  const [account, repository] = parts;
  if (parts.length !== 2 || account === void 0 || repository === void 0) {
    return refused("repository must be https://github.com/<account>/<repository>");
  }
  if (!GITHUB_ACCOUNT.test(account)) return refused(`repository account "${account}" is not a GitHub account name`);
  const badName = !GITHUB_REPOSITORY.test(repository) || repository === "." || repository === "..";
  if (badName || repository.endsWith(".git")) {
    return refused(`repository name "${repository}" is not accepted`);
  }
  return parsed({ account, repository });
}

// src/index/line.ts
var RUNTIMES = ["core", "freestanding", "std"];
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function requiredText(fields, key) {
  const value = fields[key];
  if (value === void 0) return refused(`missing field "${key}"`);
  if (typeof value !== "string") return refused(`field "${key}" must be a string`);
  return parsed(value);
}
function parseDependency(entry, position) {
  const where = `dependencies[${position}]`;
  if (!isPlainObject(entry)) return refused(`${where} must be an object`);
  for (const key of ["name", "package", "requirement"]) {
    if (typeof entry[key] !== "string") return refused(`${where}.${key} must be a string`);
  }
  const registry = entry["registry"];
  if (registry !== void 0 && typeof registry !== "string") {
    return refused(`${where}.registry must be a string`);
  }
  return parsed({
    name: entry["name"],
    package: entry["package"],
    requirement: entry["requirement"],
    ...registry === void 0 ? {} : { registry }
  });
}
function parseDependencies(value) {
  if (value === void 0) return parsed([]);
  if (!Array.isArray(value)) return refused('field "dependencies" must be a list');
  const items = [];
  for (const [position, entry] of value.entries()) {
    const dependency = parseDependency(entry, position);
    if (!dependency.ok) return dependency;
    items.push(dependency.value);
  }
  return parsed(items);
}
function parseEffects(value) {
  if (value === void 0) return parsed([]);
  const isTextList = Array.isArray(value) && value.every((entry) => typeof entry === "string");
  return isTextList ? parsed(value) : refused('field "effects" must be a list of names');
}
function parseOptionalChecksum(fields, key) {
  const value = fields[key];
  if (value === void 0) return parsed(void 0);
  if (typeof value !== "string" || !isChecksum(value)) {
    return refused(`field "${key}" must be sha256: and 64 lower case hex digits`);
  }
  return parsed(value);
}
function parseFullName(name) {
  const [owner, packageName, ...rest] = name.split("/");
  const valid = rest.length === 0 && owner !== void 0 && packageName !== void 0 && isOwnerName(owner) && isPackageName(packageName);
  return valid ? parsed({ owner, packageName }) : refused(`"${name}" is not a package name <owner>/<name>`);
}
function parseScalars(fields) {
  const name = requiredText(fields, "name");
  if (!name.ok) return name;
  const full = parseFullName(name.value);
  if (!full.ok) return full;
  const version = requiredText(fields, "version");
  if (!version.ok) return version;
  if (!isVersion(version.value)) return refused(`"${version.value}" is not a version`);
  const sha256 = requiredText(fields, "sha256");
  if (!sha256.ok) return sha256;
  if (!isChecksum(sha256.value)) return refused('field "sha256" must be sha256: and 64 lower case hex digits');
  const compiler = requiredText(fields, "compiler");
  if (!compiler.ok) return compiler;
  if (!isVersion(compiler.value)) return refused(`compiler "${compiler.value}" is not a version`);
  const runtime = requiredText(fields, "runtime");
  if (!runtime.ok) return runtime;
  if (!RUNTIMES.includes(runtime.value)) return refused(`runtime "${runtime.value}" is not core, freestanding or std`);
  return parsed({
    name: name.value,
    ...full.value,
    version: version.value,
    sha256: sha256.value,
    compiler: compiler.value,
    runtime: runtime.value
  });
}
function parseOptionals(fields) {
  const dependencies = parseDependencies(fields["dependencies"]);
  if (!dependencies.ok) return dependencies;
  const effects = parseEffects(fields["effects"]);
  if (!effects.ok) return effects;
  const interfaceHash = parseOptionalChecksum(fields, "interface");
  if (!interfaceHash.ok) return interfaceHash;
  const yanked = fields["yanked"] ?? false;
  if (typeof yanked !== "boolean") return refused('field "yanked" must be true or false');
  return parsed({
    dependencies: dependencies.value,
    effects: effects.value,
    ...interfaceHash.value === void 0 ? {} : { interfaceHash: interfaceHash.value },
    yanked
  });
}
function parseIndexLine(raw) {
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return refused("not valid JSON");
  }
  if (!isPlainObject(json)) return refused("must be a JSON object");
  const scalars = parseScalars(json);
  if (!scalars.ok) return scalars;
  const optionals = parseOptionals(json);
  if (!optionals.ok) return optionals;
  return parsed({ raw, ...scalars.value, ...optionals.value, fields: json });
}

// src/index/file.ts
function parseIndexFile(bytes, packageName) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("index file is not valid UTF-8");
  const lines = [];
  const seenVersions = /* @__PURE__ */ new Set();
  for (const [position, raw] of text.split("\n").entries()) {
    if (raw.trim() === "") continue;
    const lineNumber = position + 1;
    const line = parseIndexLine(raw);
    if (!line.ok) return refused(`line ${lineNumber}: ${line.message}`);
    if (line.value.name !== packageName) {
      return refused(`line ${lineNumber}: names ${line.value.name}, not ${packageName}`);
    }
    if (seenVersions.has(line.value.version)) {
      return refused(`line ${lineNumber}: version ${line.value.version} appears twice`);
    }
    seenVersions.add(line.value.version);
    lines.push({ lineNumber, line: line.value });
  }
  return parsed(lines);
}

// src/index/yanked.ts
function readFields(raw) {
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    return void 0;
  }
  return typeof json === "object" && json !== null && !Array.isArray(json) ? json : void 0;
}
function isYanked(fields) {
  return fields["yanked"] === true;
}
function withoutYanked(fields) {
  return JSON.stringify(Object.entries(fields).filter(([key]) => key !== "yanked"));
}
function differsOnlyInYanked(before, after) {
  const left = readFields(before);
  const right = readFields(after);
  if (left === void 0 || right === void 0) return false;
  return withoutYanked(left) === withoutYanked(right) && isYanked(left) !== isYanked(right);
}

// src/source/provenance.ts
var COMMIT = /^[0-9a-f]{40}$/;
var DIRECTORY_SEGMENT = /^[A-Za-z0-9._-]+$/;
function formatProvenance(provenance) {
  const { commit, directory, repository, tag } = provenance;
  return `${JSON.stringify({ commit, directory, repository, tag })}
`;
}
function isDirectory(text) {
  if (text === "") return true;
  return text.split("/").every((part) => DIRECTORY_SEGMENT.test(part) && part !== "." && part !== "..");
}
function readProvenance(json) {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json;
  const keys = Object.keys(fields).sort().join(",");
  if (keys !== "commit,directory,repository,tag") {
    return refused("must have exactly the keys commit, directory, repository and tag");
  }
  const { commit, directory, repository, tag } = fields;
  if ([commit, directory, repository, tag].some((entry) => typeof entry !== "string")) {
    return refused("every value must be a string");
  }
  return parsed({ commit, directory, repository, tag });
}
function checkValues(provenance) {
  if (!COMMIT.test(provenance.commit)) return "commit must be 40 lower case hex digits";
  if (!isDirectory(provenance.directory)) return `directory "${provenance.directory}" is not a relative path`;
  const address = parseRepositoryUrl(provenance.repository);
  return address.ok ? void 0 : address.message;
}
function parseProvenance(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("not valid UTF-8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("not valid JSON");
  }
  const provenance = readProvenance(json);
  if (!provenance.ok) return provenance;
  const problem = checkValues(provenance.value);
  if (problem !== void 0) return refused(problem);
  if (text !== formatProvenance(provenance.value)) {
    return refused("must be one compact JSON line with the keys in alphabetical order, and a newline");
  }
  return provenance;
}

// src/publication/paths.ts
var ALLOWED_DIRECTORIES = ["index", "owners", "accounts", "sources", "provenance"];
var PROVENANCE_SUFFIX = ".json";
function classifyUnder(directory, parts) {
  const [owner, packageName, file] = parts;
  if (owner === void 0 || !isOwnerName(owner)) return void 0;
  if (directory === "owners" && parts.length === 1) return { kind: "owners", owner };
  if (directory === "accounts" && parts.length === 1) return { kind: "accounts", owner };
  if (packageName === void 0 || !isPackageName(packageName)) return void 0;
  if (directory === "index" && parts.length === 2) return { kind: "index", owner, packageName };
  if (directory === "sources" && parts.length === 2) return { kind: "sources", owner, packageName };
  if (directory === "provenance" && parts.length === 3 && file?.endsWith(PROVENANCE_SUFFIX)) {
    const version = file.slice(0, -PROVENANCE_SUFFIX.length);
    return isVersion(version) ? { kind: "provenance", owner, packageName, version } : void 0;
  }
  return void 0;
}
function classifyPath(path) {
  const [directory, ...parts] = path.split("/");
  const allowed = ALLOWED_DIRECTORIES.find((name) => name === directory);
  if (allowed === void 0 || parts.length === 0) return { kind: "outside" };
  const registryPath = classifyUnder(allowed, parts);
  return registryPath === void 0 ? { kind: "malformed", directory: allowed } : { kind: "registry", path: registryPath };
}

// src/publication/index-append.ts
var NO_BYTES = new Uint8Array(0);

// src/actions/runtime/checkout-tree.ts
var REGISTRY_FILES = ["config.json", "stores.json"];
var GIT_DIRECTORY = ".git";
async function readEntry(directory, relative, tree) {
  const path = join(directory, ...relative.split("/"));
  const entry = await lstat(path);
  if (entry.isSymbolicLink()) throw new Error(`${relative} is a symbolic link; the registry does not follow links`);
  if (entry.isFile()) {
    tree.set(relative, new Uint8Array(await readFile(path)));
    return;
  }
  if (!entry.isDirectory()) throw new Error(`${relative} is not a regular file or directory`);
  const names = (await readdir(path)).sort();
  for (const name of names) await readEntry(directory, `${relative}/${name}`, tree);
}
async function present(directory, name) {
  return lstat(join(directory, name)).then(() => true, () => false);
}
async function readCheckout(directory, scope = "registry") {
  const tree = /* @__PURE__ */ new Map();
  const top = scope === "registry" ? [...REGISTRY_FILES, ...ALLOWED_DIRECTORIES] : (await readdir(directory)).filter((name) => name !== GIT_DIRECTORY).sort();
  for (const name of top) {
    if (await present(directory, name)) await readEntry(directory, name, tree);
  }
  return tree;
}

// src/actions/runtime/inputs.ts
function inputVariable(name) {
  return `INPUT_${name.replaceAll(" ", "_").toUpperCase()}`;
}
function readInput(env, name) {
  const value = env[inputVariable(name)]?.trim();
  return value === void 0 || value === "" ? void 0 : value;
}
function requireInput(env, name) {
  const value = readInput(env, name);
  if (value === void 0) throw new Error(`the input "${name}" is required`);
  return value;
}

// src/actions/runtime/job-output.ts
import { randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";
async function appendSummary(env, markdown) {
  const path = env["GITHUB_STEP_SUMMARY"];
  if (path === void 0 || path === "") return;
  await appendFile(path, markdown.endsWith("\n") ? markdown : `${markdown}
`);
}
async function setOutput(env, name, value) {
  const path = env["GITHUB_OUTPUT"];
  if (path === void 0 || path === "") return;
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) throw new Error(`"${name}" is not an output name`);
  if (!/[\r\n]/.test(value)) {
    await appendFile(path, `${name}=${value}
`);
    return;
  }
  let delimiter = `registry_${randomUUID()}`;
  while (value.includes(delimiter)) delimiter = `registry_${randomUUID()}`;
  await appendFile(path, `${name}<<${delimiter}
${value}
${delimiter}
`);
}

// src/actions/runtime/markdown.ts
function markdownText(text) {
  return text.replace(/\s+/g, " ").replace(/[\\|<>`[\]]/g, (character) => `\\${character}`).trim();
}
function commandData(text) {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

// src/actions/runtime/rebuild-environment.ts
var KEPT_VARIABLES = ["PATH", "HOME", "USER", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TERM", "CC", "CXX", "CI"];
function rebuildEnvironment(env) {
  const kept = {};
  for (const name of KEPT_VARIABLES) {
    const value = env[name];
    if (value !== void 0) kept[name] = value;
  }
  return kept;
}

// src/actions/runtime/run-action.ts
function oneLine(text) {
  return text.replace(/\s+/g, " ").trim();
}
async function runAction(env, body, write = (text) => process.stdout.write(text)) {
  let result;
  try {
    result = await body(env);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    write(`::error::${commandData(reason)}
`);
    await appendSummary(env, `## The action failed

${markdownText(reason)}
`);
    return 1;
  }
  for (const line of result.lines) write(`- ${oneLine(line)}
`);
  await appendSummary(env, result.summary);
  for (const [name, value] of Object.entries(result.outputs ?? {})) await setOutput(env, name, value);
  return result.passed ? 0 : 1;
}

// src/actions/runtime/work-directory.ts
import { tmpdir } from "node:os";
import { join as join2, resolve } from "node:path";
function workDirectory(env) {
  const given = readInput(env, "work-dir");
  return resolve(given ?? join2(env["RUNNER_TEMP"] ?? tmpdir(), "registry-work"));
}

// src/actions/rebuild/environment.ts
import { resolve as resolve4 } from "node:path";

// src/rebuild/child-environment.ts
function childEnvironment(parent, extra = {}) {
  const kept = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== void 0 && !name.startsWith("GIT_")) kept[name] = value;
  }
  return { ...kept, GIT_TERMINAL_PROMPT: "0", ...extra };
}

// src/rebuild/process-rebuilder.ts
import { mkdir, mkdtemp, readFile as readFile2, rm, stat } from "node:fs/promises";
import { join as join3, resolve as resolve2, sep } from "node:path";
import { pathToFileURL } from "node:url";

// src/rebuild/process-runner.ts
import { execFile } from "node:child_process";
var EXCERPT_LENGTH = 500;
var TIMEOUT_MILLISECONDS = 10 * 60 * 1e3;
var MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
function stderrExcerpt(stderr) {
  const trimmed = stderr.trim();
  return trimmed.length <= EXCERPT_LENGTH ? trimmed : `...${trimmed.slice(-EXCERPT_LENGTH)}`;
}
var ExecProcessRunner = class {
  run(command) {
    return new Promise((resolve5, reject) => {
      const options = { cwd: command.cwd, env: { ...command.env }, timeout: TIMEOUT_MILLISECONDS, maxBuffer: MAX_OUTPUT_BYTES };
      execFile(command.file, [...command.args], options, (error, stdout, stderr) => {
        if (error === null) {
          resolve5(stdout);
          return;
        }
        const reason = stderr.trim() === "" ? error.message : stderrExcerpt(stderr);
        reject(new Error(`${command.label} failed: ${reason}`));
      });
    });
  }
};

// src/rebuild/process-rebuilder.ts
var COMMIT2 = /^[0-9a-f]{40}$/;
var GIT_SETTINGS = ["-c", "core.autocrlf=false"];
var ProcessRebuilder = class {
  constructor(options) {
    this.options = options;
    this.runner = options.runner ?? new ExecProcessRunner();
    this.environment = options.environment ?? process.env;
  }
  options;
  runner;
  environment;
  workDirectories = [];
  /** The files of the build: the index line, the provenance, and the archive's path in the output directory. */
  async rebuild(request) {
    const sourceDirectory = this.checkSafe(request);
    await mkdir(this.options.workRoot, { recursive: true });
    const work = await mkdtemp(join3(this.options.workRoot, "rebuild-"));
    this.workDirectories.push(work);
    const clone = join3(work, "repository");
    const output = join3(work, "out");
    await this.checkout(request, clone);
    await this.publish(request, join3(clone, sourceDirectory), output);
    return this.readOutput(request, output);
  }
  /** Removes every directory this rebuilder created. The archives it returned are gone after this. */
  async dispose() {
    const directories = this.workDirectories.splice(0);
    await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
  }
  checkSafe(request) {
    if (!COMMIT2.test(request.commit)) throw new Error(`"${request.commit}" is not a full commit id`);
    if (request.repository.startsWith("-")) throw new Error(`"${request.repository}" is not a repository URL`);
    const parts = request.directory === "" ? [] : request.directory.split("/");
    if (parts.some((part) => part === "" || part === "." || part === "..")) {
      throw new Error(`"${request.directory}" is not a directory inside the repository`);
    }
    return request.directory;
  }
  async checkout(request, clone) {
    const cwd = this.options.workRoot;
    const url = `${request.repository}.git`;
    const cloneArguments = [...GIT_SETTINGS, "-c", "core.symlinks=false", "clone", "--quiet", "--no-checkout", "--filter=blob:none", "--", url, clone];
    await this.git("git clone", cloneArguments, cwd);
    await this.git("git checkout", [...GIT_SETTINGS, "checkout", "--quiet", "--detach", request.commit], clone);
    const head = (await this.git("git rev-parse", [...GIT_SETTINGS, "rev-parse", "HEAD"], clone)).trim();
    if (head !== request.commit) throw new Error(`git checkout left HEAD at ${head}, not ${request.commit}`);
  }
  git(label, args, cwd) {
    return this.runner.run({ file: "git", args, cwd, env: childEnvironment(this.environment), label });
  }
  async publish(request, packageDirectory, output) {
    const base = pathToFileURL(resolve2(this.options.baseIndexDirectory)).href;
    const args = ["publish", "--package", request.package, "--to", base, "--out", output];
    const env = childEnvironment(this.environment, { ACTUS_HOME: join3(output, "..", "actus-home") });
    await this.runner.run({ file: this.options.actusBinary, args, cwd: packageDirectory, env, label: "actus publish" });
  }
  /**
   * Reads what `actus publish --package` wrote below `output`: the last line of
   * `index/<owner>/<name>`, `provenance/<owner>/<name>/<version>.json` of that line's version, and
   * the archive at the path the `dl` template of the base index's `config.json` names below the
   * base URL (the compiler's rule, `archiveKey`); it throws when that file is missing.
   */
  async readOutput(request, output) {
    const [owner = "", name = ""] = request.package.split("/");
    const indexText = await readText(join3(output, "index", owner, name));
    const indexLine = indexText.split("\n").filter((line2) => line2.trim() !== "").at(-1);
    if (indexLine === void 0) throw new Error(`actus publish wrote an empty index file for ${request.package}`);
    const line = parseIndexLine(indexLine);
    if (!line.ok) throw new Error(`actus publish wrote an index line that does not parse: ${line.message}`);
    const provenance = await readText(join3(output, "provenance", owner, name, `${line.value.version}.json`));
    const archivePath = await this.archivePathOf(output, { owner, name, version: line.value.version });
    return { indexLine, provenance, archivePath };
  }
  async archivePathOf(output, coordinates) {
    const config = parseRegistryConfig(await readFile2(join3(this.options.baseIndexDirectory, "config.json")));
    if (!config.ok) throw new Error(config.message);
    const base = pathToFileURL(resolve2(this.options.baseIndexDirectory)).href;
    const key = archiveKey(config.value.dl, coordinates, base);
    const archivePath = resolve2(output, ...key.split("/"));
    if (!archivePath.startsWith(resolve2(output) + sep) || !await stat(archivePath).then((entry) => entry.isFile(), () => false)) {
      throw new Error(`actus publish wrote no archive at ${key}`);
    }
    return archivePath;
  }
};
async function readText(path) {
  const text = decodeUtf8(new Uint8Array(await readFile2(path)));
  if (text === void 0) throw new Error(`${path} is not valid UTF-8`);
  return text;
}

// src/actions/rebuild/run.ts
import { copyFile, mkdir as mkdir2, readFile as readFile3, writeFile } from "node:fs/promises";
import { dirname, join as join4, resolve as resolve3, sep as sep2 } from "node:path";

// src/upload/plan.ts
function linesOf(tree, path) {
  const bytes = tree.get(path);
  if (bytes === void 0) return [];
  const parsed2 = parseIndexFile(bytes, path.slice("index/".length));
  if (!parsed2.ok) throw new Error(`${path}: ${parsed2.message}`);
  return parsed2.value;
}
function requirePath(tree, path, what) {
  if (!tree.has(path)) throw new Error(`the merged tree has no ${what} at ${path}`);
}
function yankOf(before, after, path) {
  const old = linesOf(before, path);
  const current = linesOf(after, path);
  if (old.length === 0 || old.length !== current.length) return void 0;
  const changed = current.filter((entry, position) => entry.line.raw !== old[position]?.line.raw);
  const [only, ...rest] = changed;
  const previous = only === void 0 ? void 0 : old[current.indexOf(only)];
  if (only === void 0 || rest.length > 0 || previous === void 0) return void 0;
  if (!differsOnlyInYanked(previous.line.raw, only.line.raw)) return void 0;
  const { owner, packageName, version, yanked } = only.line;
  return { owner, name: packageName, version, yanked, indexPath: path };
}
function newLines(before, after, path) {
  const old = before.get(path);
  const current = after.get(path) ?? new Uint8Array();
  if (old !== void 0 && !(current.length > old.length && startsWithBytes(current, old))) {
    throw new Error(`${path} was not changed by appending: the upload only follows appended index lines`);
  }
  const oldLines = linesOf(before, path);
  const lines = linesOf(after, path);
  return lines.slice(oldLines.length).map((entry) => entry.line);
}
function planUpload(beforeTree, afterTree) {
  const changes = diffTrees(beforeTree, afterTree);
  const deleted = changes.deleted.find((path) => classifyPath(path).kind === "registry");
  if (deleted !== void 0) throw new Error(`${deleted} was deleted: the registry only appends`);
  const provenanceChanged = changes.modified.find((path) => path.startsWith("provenance/"));
  if (provenanceChanged !== void 0) throw new Error(`${provenanceChanged} was modified: provenance is written once`);
  const indexPaths = [...changes.added, ...changes.modified].filter((path) => classifyPath(path).kind === "registry" && path.startsWith("index/")).sort();
  const publications = [];
  const yanks = [];
  for (const indexPath of indexPaths) {
    const yank = changes.modified.includes(indexPath) ? yankOf(beforeTree, afterTree, indexPath) : void 0;
    if (yank !== void 0) {
      yanks.push(yank);
      continue;
    }
    for (const line of newLines(beforeTree, afterTree, indexPath)) {
      const ownersPath = `owners/${line.owner}`;
      const provenancePath = `provenance/${line.owner}/${line.packageName}/${line.version}.json`;
      requirePath(afterTree, ownersPath, "names file");
      requirePath(afterTree, provenancePath, "provenance file");
      publications.push({ owner: line.owner, name: line.packageName, version: line.version, sha256: line.sha256, line, indexPath, ownersPath, provenancePath });
    }
  }
  return { publications, yanks };
}

// node_modules/aws4fetch/dist/aws4fetch.esm.mjs
var encoder2 = new TextEncoder();

// src/actions/rebuild/run.ts
var LIST_FILE = "rebuilt.txt";
function readableConfig(after) {
  const bytes = after.get("config.json");
  if (bytes === void 0) throw new Error("the merged tree has no config.json");
  const config = parseRegistryConfig(bytes);
  if (!config.ok) throw new Error(config.message);
  return config.value.dl;
}
async function rebuildOne(publication, after, options, dl) {
  const provenance = parseProvenance(after.get(publication.provenancePath) ?? new Uint8Array());
  if (!provenance.ok) throw new Error(`${publication.provenancePath}: ${provenance.message}`);
  const rebuilt = await options.rebuilder.rebuild({
    repository: provenance.value.repository,
    commit: provenance.value.commit,
    directory: provenance.value.directory,
    package: `${publication.owner}/${publication.name}`,
    version: publication.version
  });
  if (rebuilt.indexLine !== publication.line.raw) throw new Error(`the rebuilt index line differs from the merged line; the build wrote ${rebuilt.indexLine}`);
  const bytes = new Uint8Array(await readFile3(rebuilt.archivePath));
  const actual = sha256Checksum(bytes);
  if (actual !== publication.sha256) throw new Error(`the rebuilt archive has ${actual}, the merged index line says ${publication.sha256}`);
  const key = archiveKey(dl, { owner: publication.owner, name: publication.name, version: publication.version }, options.baseUrl);
  const target = resolve3(options.outDirectory, ...key.split("/"));
  if (!target.startsWith(resolve3(options.outDirectory) + sep2)) throw new Error(`the archive key ${key} leaves the out directory`);
  await mkdir2(dirname(target), { recursive: true });
  await copyFile(rebuilt.archivePath, target);
  return key;
}
async function outcomeOf(publication, after, options, dl) {
  const label = `${publication.owner}/${publication.name} ${publication.version}`;
  try {
    return { label, key: await rebuildOne(publication, after, options, dl) };
  } catch (error) {
    return { label, problem: error instanceof Error ? error.message : String(error) };
  }
}
function summarize(outcomes) {
  if (outcomes.length === 0) return "## Rebuild\n\nThe push published no version.\n";
  const rows = outcomes.map((outcome) => `| ${markdownText(outcome.label)} | ${markdownText(outcome.key ?? "failed")} | ${markdownText(outcome.problem ?? "rebuilt, sha256 equal to the merged line")} |`);
  return ["## Rebuild", "", "| Version | Archive | Result |", "| --- | --- | --- |", ...rows, ""].join("\n");
}
async function runRebuildAction(options) {
  const before = await readCheckout(options.beforeDirectory);
  const after = await readCheckout(options.afterDirectory);
  const plan = planUpload(before, after);
  const dl = plan.publications.length === 0 ? "" : readableConfig(after);
  const outcomes = [];
  for (const publication of plan.publications) outcomes.push(await outcomeOf(publication, after, options, dl));
  const lines = outcomes.map((outcome) => outcome.problem === void 0 ? `rebuilt ${outcome.label} as ${outcome.key ?? ""}` : `failed ${outcome.label}: ${outcome.problem}`);
  const versions = outcomes.map((outcome) => outcome.label).join("\n");
  await mkdir2(options.outDirectory, { recursive: true });
  await writeFile(join4(options.outDirectory, LIST_FILE), versions === "" ? "" : `${versions}
`);
  return { passed: outcomes.every((outcome) => outcome.problem === void 0), summary: summarize(outcomes), lines, outputs: { versions } };
}

// src/actions/rebuild/environment.ts
async function rebuildFromEnvironment(env) {
  const beforeDirectory = resolve4(requireInput(env, "before"));
  const baseUrl = readInput(env, "base-url");
  const rebuilder = new ProcessRebuilder({
    actusBinary: resolve4(requireInput(env, "actus")),
    baseIndexDirectory: beforeDirectory,
    workRoot: workDirectory(env),
    environment: rebuildEnvironment(env)
  });
  try {
    return await runRebuildAction({
      beforeDirectory,
      afterDirectory: resolve4(requireInput(env, "after")),
      outDirectory: resolve4(requireInput(env, "out")),
      rebuilder,
      ...baseUrl === void 0 ? {} : { baseUrl }
    });
  } finally {
    await rebuilder.dispose();
  }
}

// src/actions/rebuild/main.ts
process.exitCode = await runAction(process.env, rebuildFromEnvironment);
/*! Bundled license information:

aws4fetch/dist/aws4fetch.esm.mjs:
  (**
   * @license MIT <https://opensource.org/licenses/MIT>
   * @copyright Michael Hart 2024
   *)
*/
