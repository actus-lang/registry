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
function encodeUtf8(text) {
  return encoder.encode(text);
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
function finding(code, message, details = {}) {
  return { code, message, ...details };
}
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
function isNumericId(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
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
function changesYanked(before, after) {
  const left = readFields(before);
  const right = readFields(after);
  return left !== void 0 && right !== void 0 && isYanked(left) !== isYanked(right);
}

// src/index/owners.ts
function parseOwnersFile(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("names file is not valid UTF-8");
  const names = [];
  for (const [position, line] of text.split("\n").entries()) {
    if (line === "") continue;
    if (!isPackageName(line)) return refused(`line ${position + 1}: "${line}" is not a package name`);
    if (names.includes(line)) return refused(`line ${position + 1}: "${line}" appears twice`);
    names.push(line);
  }
  return parsed(names);
}

// src/identity/account-record.ts
function formatAccountRecord(record) {
  const ordered = { id: record.id, kind: record.kind, provider: record.provider };
  if (record.publishers !== void 0) ordered["publishers"] = record.publishers;
  return `${JSON.stringify(ordered)}
`;
}
function readPublishers(value) {
  if (value === void 0) return parsed(void 0);
  const isIdList = Array.isArray(value) && value.every(isNumericId);
  if (!isIdList) return refused('"publishers" must be a list of account ids');
  const ids = value;
  if (new Set(ids).size !== ids.length) return refused('"publishers" lists an id twice');
  return parsed(ids);
}
function readRecord(json) {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json;
  const unknownKey = Object.keys(fields).find((key) => !["provider", "id", "kind", "publishers"].includes(key));
  if (unknownKey !== void 0) return refused(`unknown field "${unknownKey}"`);
  if (fields["provider"] !== "github") return refused('"provider" must be "github"');
  const id = fields["id"];
  if (!isNumericId(id)) return refused('"id" must be a positive integer');
  const kind = fields["kind"];
  if (kind !== "user" && kind !== "organization") return refused('"kind" must be "user" or "organization"');
  const publishers = readPublishers(fields["publishers"]);
  if (!publishers.ok) return publishers;
  if (publishers.value !== void 0 && kind !== "organization") {
    return refused('"publishers" is allowed for an organization only');
  }
  const base = { provider: "github", id, kind };
  return parsed(publishers.value === void 0 ? base : { ...base, publishers: publishers.value });
}
function parseAccountRecord(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("not valid UTF-8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("not valid JSON");
  }
  const record = readRecord(json);
  if (!record.ok) return record;
  if (text !== formatAccountRecord(record.value)) {
    return refused(`must be written exactly as ${formatAccountRecord(record.value).trimEnd()} and a newline`);
  }
  return record;
}

// src/identity/decision.ts
async function checkOwnerAccount(input) {
  const { owner, record, github } = input;
  const current = await github.findAccount(owner);
  if (current === void 0) {
    return [finding("ACCOUNT_NOT_FOUND", `GitHub has no account named ${owner}`, { path: `accounts/${owner}` })];
  }
  const findings = [];
  if (current.id !== record.id) {
    const message = `${owner} is now account ${current.id}, but the record names account ${record.id}: the name was renamed or recreated`;
    findings.push(finding("ACCOUNT_ID_MISMATCH", message, { path: `accounts/${owner}` }));
  } else if (current.kind !== record.kind) {
    const message = `${owner} is a ${current.kind} on GitHub, but the record says ${record.kind}`;
    findings.push(finding("ACCOUNT_KIND_MISMATCH", message, { path: `accounts/${owner}` }));
  }
  return findings;
}
function mayActForOwner(record, authorId) {
  if (record.kind === "user") return authorId === record.id;
  return record.publishers?.includes(authorId) ?? false;
}
async function checkIdentity(input) {
  const findings = await checkOwnerAccount(input);
  if (!mayActForOwner(input.record, input.authorId)) {
    const message = `account ${input.authorId} may not publish for ${input.owner}`;
    findings.push(finding("AUTHOR_NOT_ALLOWED", message, { path: `accounts/${input.owner}` }));
  }
  return findings;
}

// src/identity/publisher-line.ts
var PUBLISHER_LINE = /^Publisher: (github|github-workflow):([1-9][0-9]{0,15})$/;
function parsePublisherLine(body) {
  const lines = body.split("\n").map((line) => line.endsWith("\r") ? line.slice(0, -1) : line);
  const last = lines.findLast((line) => line.trim() !== "");
  const match = last === void 0 ? null : PUBLISHER_LINE.exec(last);
  const id = Number(match?.[2]);
  if (match === null || !Number.isSafeInteger(id)) return void 0;
  return match[1] === "github" ? { kind: "github", accountId: id } : { kind: "github-workflow", repositoryId: id };
}
function isRegistryAppAuthor(author, appLogin) {
  return author !== void 0 && appLogin !== void 0 && appLogin !== "" && author.login === appLogin && author.type === "Bot";
}

// src/identity/workflow-publisher.ts
async function checkWorkflowPublisher(input) {
  const findings = await checkOwnerAccount({ owner: input.owner, record: input.record, authorId: 0, github: input.github });
  if (input.repositoryId !== input.binding.repositoryId) {
    const message = `the workflow repository ${input.repositoryId} is not the repository ${input.binding.repositoryId} that sources/${input.owner} binds`;
    findings.push(finding("WORKFLOW_REPOSITORY_MISMATCH", message, { path: `accounts/${input.owner}` }));
  }
  return findings;
}

// src/source/provenance.ts
var COMMIT = /^[0-9a-f]{40}$/;
var DIRECTORY_SEGMENT = /^[A-Za-z0-9._-]+$/;
function formatProvenance(provenance) {
  const { commit, directory, repository, tag } = provenance;
  return `${JSON.stringify({ commit, directory, repository, tag })}
`;
}
function expectedTag(directory, version) {
  return directory === "" ? `v${version}` : `${directory}/v${version}`;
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
function repositoryAddress(provenance) {
  const address = parseRepositoryUrl(provenance.repository);
  if (!address.ok) throw new Error(`provenance repository is not valid: ${address.message}`);
  return address.value;
}

// src/source/decision.ts
async function checkRepository(input) {
  const { owner, packageName, account, binding, provenance, github } = input;
  const { account: repositoryAccount, repository } = repositoryAddress(provenance);
  const found = await github.findRepository(repositoryAccount, repository);
  const bindingPath = `sources/${owner}/${packageName}`;
  if (found === void 0) {
    return [finding("REPOSITORY_NOT_FOUND", `GitHub has no repository ${repositoryAccount}/${repository}`, { path: bindingPath })];
  }
  const findings = [];
  if (found.ownerId !== account.id) {
    const message = `${repositoryAccount}/${repository} belongs to account ${found.ownerId}, not to ${owner} (account ${account.id})`;
    findings.push(finding("REPOSITORY_OWNER_MISMATCH", message, { path: bindingPath }));
  }
  if (found.id !== binding.repositoryId) {
    const message = `${repositoryAccount}/${repository} is repository ${found.id}, but ${bindingPath} binds repository ${binding.repositoryId}`;
    findings.push(finding("SOURCE_BINDING_MISMATCH", message, { path: bindingPath }));
  }
  return findings;
}
async function checkTag(input) {
  const { provenance, github, owner, packageName, version } = input;
  const { account, repository } = repositoryAddress(provenance);
  const commit = await github.resolveTag(account, repository, provenance.tag);
  const path = `provenance/${owner}/${packageName}/${version}.json`;
  if (commit === void 0) {
    return [finding("TAG_NOT_FOUND", `tag ${provenance.tag} does not exist in ${account}/${repository}`, { path })];
  }
  if (commit !== provenance.commit) {
    const message = `tag ${provenance.tag} names commit ${commit}, not the recorded ${provenance.commit}: the tag was moved`;
    return [finding("TAG_MOVED", message, { path })];
  }
  return [];
}
async function checkSource(input) {
  return [...await checkRepository(input), ...await checkTag(input)];
}

// src/source/source-record.ts
function formatSourceRecord(record) {
  return `${JSON.stringify({ provider: record.provider, repository_id: record.repositoryId })}
`;
}
function parseSourceRecord(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("not valid UTF-8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("not valid JSON");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json;
  const repositoryId = fields["repository_id"];
  if (fields["provider"] !== "github") return refused('"provider" must be "github"');
  if (!isNumericId(repositoryId)) return refused('"repository_id" must be a positive integer');
  const record = { provider: "github", repositoryId };
  if (text !== formatSourceRecord(record)) {
    return refused(`must be written exactly as ${formatSourceRecord(record).trimEnd()} and a newline`);
  }
  return parsed(record);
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

// src/publication/changed-paths.ts
function checkChangedPaths(changes) {
  const findings = [];
  for (const path of changes.deleted) {
    findings.push(finding("PATH_DELETED", `${path} is deleted; a publication only adds`, { path }));
  }
  for (const path of [...changes.added, ...changes.modified].sort()) {
    const kind = classifyPath(path);
    if (kind.kind === "outside") {
      const allowed = ALLOWED_DIRECTORIES.join("/, ");
      findings.push(finding("PATH_NOT_ALLOWED", `${path} is outside ${allowed}/`, { path }));
    } else if (kind.kind === "malformed") {
      findings.push(finding("PATH_SHAPE", `${path} is not a valid path under ${kind.directory}/`, { path }));
    }
  }
  return findings;
}

// src/publication/index-append.ts
var NO_BYTES = new Uint8Array(0);
function appendedText(input) {
  const base = input.base ?? NO_BYTES;
  if (!startsWithBytes(input.head, base)) {
    return finding("INDEX_BASE_CHANGED", `${input.path}: an existing line was changed, removed or reordered`, { path: input.path });
  }
  const text = decodeUtf8(input.head.subarray(base.length));
  if (text === void 0) return finding("INDEX_APPEND_FORM", `${input.path}: the new line is not valid UTF-8`, { path: input.path });
  const baseEndsCleanly = base.length === 0 || base[base.length - 1] === 10;
  if (!baseEndsCleanly) {
    return finding("INDEX_BASE_CHANGED", `${input.path}: the last existing line was extended`, { path: input.path });
  }
  return text;
}
function singleLine(path, text) {
  const lines = text.split("\n");
  const unterminated = lines.pop() !== "";
  const [first, ...more] = lines;
  if (unterminated || first === void 0 || lines.some((line) => line.trim() === "")) {
    return finding("INDEX_APPEND_FORM", `${path}: the appended line must be one non-blank line that ends with a newline`, { path });
  }
  if (more.length > 0) {
    const message = `${path}: more than one line is appended; one pull request publishes one version`;
    return finding("MULTIPLE_PUBLICATIONS", message, { path });
  }
  return first;
}
function checkNewLine(input, raw) {
  const { path, owner, packageName } = input;
  const parsedLine = parseIndexLine(raw);
  if (!parsedLine.ok) {
    return { findings: [finding("INDEX_LINE_INVALID", `${path}: the new line ${parsedLine.message}`, { path })] };
  }
  const line = parsedLine.value;
  const fullName = `${owner}/${packageName}`;
  if (line.name !== fullName) {
    return { findings: [finding("INDEX_NAME_MISMATCH", `${path}: the new line names ${line.name}, not ${fullName}`, { path })] };
  }
  return { findings: [], line };
}
function versionAlreadyPublished(input, version) {
  if (input.base === void 0) return false;
  const existing = parseIndexFile(input.base, `${input.owner}/${input.packageName}`);
  return existing.ok && existing.value.some((entry) => entry.line.version === version);
}
function checkIndexAppend(input) {
  if (input.base !== void 0 && !parseIndexFile(input.base, `${input.owner}/${input.packageName}`).ok) {
    return { findings: [finding("INDEX_BASE_INVALID", `${input.path}: the existing file is not a valid index file`, { path: input.path })] };
  }
  const appended = appendedText(input);
  if (typeof appended !== "string") return { findings: [appended] };
  const raw = singleLine(input.path, appended);
  if (typeof raw !== "string") return { findings: [raw] };
  const checked = checkNewLine(input, raw);
  if (checked.line === void 0) return checked;
  if (versionAlreadyPublished(input, checked.line.version)) {
    const message = `${input.path}: version ${checked.line.version} is already published`;
    return { findings: [finding("INDEX_VERSION_EXISTS", message, { path: input.path })] };
  }
  return checked;
}

// src/publication/owners-append.ts
function expectedHead(base, packageName, alreadyListed) {
  const baseBytes = base ?? new Uint8Array(0);
  if (alreadyListed) return baseBytes;
  const appended = encodeUtf8(`${packageName}
`);
  const combined = new Uint8Array(baseBytes.length + appended.length);
  combined.set(baseBytes);
  combined.set(appended, baseBytes.length);
  return combined;
}
function checkOwnersAppend(input) {
  const { path, packageName, base, head } = input;
  if (head === void 0) {
    return [finding("OWNERS_NAME_MISSING", `${path} does not list ${packageName}`, { path })];
  }
  const names = parseOwnersFile(head);
  if (!names.ok) return [finding("OWNERS_INVALID", `${path}: ${names.message}`, { path })];
  if (!names.value.includes(packageName)) {
    return [finding("OWNERS_NAME_MISSING", `${path} does not list ${packageName}`, { path })];
  }
  const baseNames = base === void 0 ? parsed([]) : parseOwnersFile(base);
  if (!baseNames.ok) {
    return [finding("OWNERS_INVALID", `${path}: the existing file is invalid: ${baseNames.message}`, { path })];
  }
  const listed = baseNames.value.includes(packageName);
  if (!bytesEqual(head, expectedHead(base, packageName, listed))) {
    const rule = listed ? "unchanged, because the name is already listed" : `the old file with ${packageName} appended once`;
    return [finding("OWNERS_CHANGED", `${path} must be ${rule}`, { path })];
  }
  return [];
}

// src/publication/provenance-file.ts
function checkProvenanceFile(input) {
  const { path, version, base, head } = input;
  if (base !== void 0) {
    return { findings: [finding("PROVENANCE_EXISTS", `${path} already exists; a published version keeps its provenance`, { path })] };
  }
  if (head === void 0) {
    return { findings: [finding("PROVENANCE_MISSING", `${path} does not exist; a publication adds it`, { path })] };
  }
  const provenance = parseProvenance(head);
  if (!provenance.ok) return { findings: [finding("PROVENANCE_FORM", `${path}: ${provenance.message}`, { path })] };
  const tag = expectedTag(provenance.value.directory, version);
  if (provenance.value.tag !== tag) {
    const message = `${path}: the tag is ${provenance.value.tag}, but the tag of ${version} in directory "${provenance.value.directory}" is ${tag}`;
    return { findings: [finding("PROVENANCE_TAG", message, { path })] };
  }
  return { findings: [], provenance: provenance.value };
}

// src/publication/yank-change.ts
function linesOf(bytes) {
  if (bytes === void 0) return void 0;
  return decodeUtf8(bytes)?.split("\n");
}
function differingPositions(before, after) {
  const length = Math.min(before.length, after.length);
  return Array.from({ length }, (_unused, position) => position).filter((position) => before[position] !== after[position]);
}
function yankPaths(base, head, changes) {
  return changes.modified.filter((path) => {
    if (classifyPath(path).kind !== "registry" || !path.startsWith("index/")) return false;
    const before = linesOf(base.get(path)) ?? [];
    const after = linesOf(head.get(path)) ?? [];
    if (before.length !== after.length) return false;
    return differingPositions(before, after).some((position) => changesYanked(before[position] ?? "", after[position] ?? ""));
  });
}
function isYankPullRequest(base, head, changes) {
  return yankPaths(base, head, changes).length > 0;
}
function notAlone(message, path) {
  return finding("YANK_NOT_ALONE", message, { path });
}
function otherChanges(changes, indexPath) {
  const all = [...changes.added, ...changes.modified, ...changes.deleted].filter((path) => path !== indexPath);
  return all.sort().map((path) => notAlone(`${path} is changed together with the yank of ${indexPath}; a yank changes one line and nothing else`, path));
}
function checkLines(path, before, after) {
  const positions = differingPositions(before, after);
  if (positions.length !== 1) return [notAlone(`${path}: ${positions.length} lines change; a yank changes one line`, path)];
  const [position = 0] = positions;
  if (!differsOnlyInYanked(before[position] ?? "", after[position] ?? "")) {
    return [notAlone(`${path}: line ${position + 1} changes more than yanked`, path)];
  }
  return [];
}
function readAccount(base, owner) {
  const path = `accounts/${owner}`;
  const bytes = base.get(path);
  if (bytes === void 0) return { findings: [finding("ACCOUNT_RECORD_MISSING", `${path} does not exist; only the owner account may yank`, { path })] };
  const record = parseAccountRecord(bytes);
  if (!record.ok) return { findings: [finding("ACCOUNT_RECORD_INVALID", `${path} ${record.message}`, { path })] };
  return { findings: [], account: record.value };
}
function inspectYank(base, head, changes) {
  const paths = yankPaths(base, head, changes);
  const [indexPath = ""] = paths;
  const [, owner = "", packageName = ""] = indexPath.split("/");
  const before = linesOf(base.get(indexPath)) ?? [];
  const after = linesOf(head.get(indexPath)) ?? [];
  const findings = [...otherChanges(changes, indexPath), ...checkLines(indexPath, before, after)];
  if (paths.length > 1) findings.push(notAlone(`${paths.length} index files change yanked; a yank changes one file`, indexPath));
  const changed = after[differingPositions(before, after)[0] ?? 0] ?? "";
  const line = parseIndexLine(changed);
  if (findings.length === 0 && !line.ok) findings.push(finding("INDEX_LINE_INVALID", `${indexPath}: the changed line ${line.message}`, { path: indexPath }));
  const account = readAccount(base, owner);
  findings.push(...account.findings);
  if (findings.length > 0 || !line.ok || account.account === void 0) return { findings };
  return yankOf(line.value, owner, packageName, indexPath, account.account);
}
function yankOf(line, owner, packageName, indexPath, account) {
  if (line.name !== `${owner}/${packageName}`) {
    return { findings: [finding("INDEX_NAME_MISMATCH", `${indexPath}: the changed line names ${line.name}, not ${owner}/${packageName}`, { path: indexPath })] };
  }
  return { findings: [], yank: { owner, packageName, version: line.version, yanked: line.yanked, account } };
}

// src/publication/record-file.ts
function existingRecord(input, base) {
  const { path, head, parse, codes } = input;
  const record = parse(base);
  if (!record.ok) {
    return { findings: [finding(codes.invalid, `${path}: the existing record is invalid: ${record.message}`, { path })], isNew: false };
  }
  if (head !== void 0 && !bytesEqual(base, head)) {
    return { findings: [finding(codes.changed, `${path} already exists and must not change`, { path })], isNew: false };
  }
  return { findings: [], record: record.value, isNew: false };
}
function addedRecord(input, head) {
  const { path, parse, codes } = input;
  if (head === void 0) {
    return { findings: [finding(codes.missing, `${path} does not exist; the first publication adds it`, { path })], isNew: true };
  }
  const record = parse(head);
  if (!record.ok) {
    return { findings: [finding(codes.invalid, `${path}: ${record.message}`, { path })], isNew: true };
  }
  return { findings: [], record: record.value, isNew: true };
}
function checkRecordFile(input) {
  return input.base === void 0 ? addedRecord(input, input.head) : existingRecord(input, input.base);
}

// src/publication/inspect.ts
function touchedIndexFiles(changes) {
  const touched = [...changes.added, ...changes.modified].sort();
  return touched.filter((path) => classifyPath(path).kind === "registry" && path.startsWith("index/"));
}
function relatedPaths(line) {
  const { owner, packageName, version } = line;
  return {
    index: `index/${owner}/${packageName}`,
    owners: `owners/${owner}`,
    account: `accounts/${owner}`,
    source: `sources/${owner}/${packageName}`,
    provenance: `provenance/${owner}/${packageName}/${version}.json`
  };
}
function checkUnrelated(changes, line) {
  const related = Object.values(relatedPaths(line));
  return [...changes.added, ...changes.modified].filter((path) => classifyPath(path).kind === "registry" && !related.includes(path)).sort().map((path) => finding("UNRELATED_CHANGE", `${path} is not part of the publication of ${line.name} ${line.version}`, { path }));
}
function checkPublicationFiles(base, head, line) {
  const { owner, packageName, version } = line;
  const { owners: ownersPath, account: accountPath, source: sourcePath, provenance: provenancePath } = relatedPaths(line);
  const owners = checkOwnersAppend({ path: ownersPath, packageName, base: base.get(ownersPath), head: head.get(ownersPath) });
  const provenance = checkProvenanceFile({ path: provenancePath, version, base: base.get(provenancePath), head: head.get(provenancePath) });
  const account = checkRecordFile({
    path: accountPath,
    base: base.get(accountPath),
    head: head.get(accountPath),
    parse: parseAccountRecord,
    codes: { missing: "ACCOUNT_RECORD_MISSING", changed: "ACCOUNT_RECORD_CHANGED", invalid: "ACCOUNT_RECORD_INVALID" }
  });
  const source = checkRecordFile({
    path: sourcePath,
    base: base.get(sourcePath),
    head: head.get(sourcePath),
    parse: parseSourceRecord,
    codes: { missing: "SOURCE_RECORD_MISSING", changed: "SOURCE_RECORD_CHANGED", invalid: "SOURCE_RECORD_INVALID" }
  });
  const findings = [...owners, ...provenance.findings, ...account.findings, ...source.findings];
  if (findings.length > 0 || !provenance.provenance || !account.record || !source.record) return { findings };
  const publication = {
    owner,
    packageName,
    version,
    indexLine: line,
    provenance: provenance.provenance,
    account: account.record,
    accountIsNew: account.isNew,
    binding: source.record,
    bindingIsNew: source.isNew
  };
  return { findings, publication };
}
function changesRecords(changes) {
  return [...changes.added, ...changes.modified, ...changes.deleted].some((path) => classifyPath(path).kind !== "outside");
}
function inspectPublication(base, head) {
  const changes = diffTrees(base, head);
  if (!changesRecords(changes)) return { kind: "maintenance", findings: [] };
  if (isYankPullRequest(base, head, changes)) return { kind: "yank", ...inspectYank(base, head, changes) };
  const findings = checkChangedPaths(changes);
  const indexFiles = touchedIndexFiles(changes);
  if (indexFiles.length !== 1) {
    const code = indexFiles.length === 0 ? "NO_PUBLICATION" : "MULTIPLE_PUBLICATIONS";
    const message = `a pull request publishes exactly one version; this one changes ${indexFiles.length} index files`;
    return { kind: "publication", findings: [...findings, finding(code, message)] };
  }
  const [indexPath = ""] = indexFiles;
  const [, owner = "", packageName = ""] = indexPath.split("/");
  const append = checkIndexAppend({ path: indexPath, owner, packageName, base: base.get(indexPath), head: head.get(indexPath) ?? new Uint8Array(0) });
  const afterIndex = [...findings, ...append.findings];
  if (append.line === void 0) return { kind: "publication", findings: afterIndex };
  const unrelated = checkUnrelated(changes, append.line);
  const files = checkPublicationFiles(base, head, append.line);
  const all = [...afterIndex, ...unrelated, ...files.findings];
  return all.length === 0 && files.publication ? { kind: "publication", findings: all, publication: files.publication } : { kind: "publication", findings: all };
}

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

// src/actions/runtime/event.ts
import { readFile as readFile2 } from "node:fs/promises";
async function readPullRequestDetails(env) {
  const path = env["GITHUB_EVENT_PATH"];
  if (path === void 0 || path === "") throw new Error("GITHUB_EVENT_PATH is not set: this action runs on a pull_request event");
  const payload = JSON.parse(await readFile2(path, "utf8"));
  const pullRequest = fieldOf(payload, "pull_request");
  const user = fieldOf(pullRequest, "user");
  const id = fieldOf(user, "id");
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error("the event payload has no pull_request.user.id");
  }
  const text = (value) => typeof value === "string" ? value : "";
  return { authorId: id, login: text(fieldOf(user, "login")), type: text(fieldOf(user, "type")), body: text(fieldOf(pullRequest, "body")) };
}
function fieldOf(value, name) {
  return typeof value === "object" && value !== null ? value[name] : void 0;
}
var QUEUE_BRANCH = /^refs\/heads\/gh-readonly-queue\/.+\/pr-([1-9][0-9]{0,8})-[0-9a-f]{40}$/;
function pullRequestNumberOfQueueBranch(headRef) {
  const digits = QUEUE_BRANCH.exec(headRef)?.[1];
  return digits === void 0 ? void 0 : Number(digits);
}
async function readQueuedPullRequestNumber(env) {
  const path = env["GITHUB_EVENT_PATH"];
  if (path === void 0 || path === "") throw new Error("GITHUB_EVENT_PATH is not set: this action runs on a pull_request or merge_group event");
  const payload = JSON.parse(await readFile2(path, "utf8"));
  const headRef = fieldOf(fieldOf(payload, "merge_group"), "head_ref");
  const number = typeof headRef === "string" ? pullRequestNumberOfQueueBranch(headRef) : void 0;
  if (number === void 0) throw new Error("merge_group.head_ref is not the branch of one pull request in the merge queue");
  return number;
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

// src/actions/verify/environment.ts
import { resolve as resolve3 } from "node:path";

// src/github/http.ts
var API = "https://api.github.com";
var MAX_TAG_LEVELS = 5;
var EXCERPT_LENGTH = 300;
function asObject(value) {
  return typeof value === "object" && value !== null ? value : {};
}
var HttpGitHubDirectory = class {
  constructor(options) {
    this.options = options;
  }
  options;
  async findAccount(name) {
    const body = await this.getJson(`/users/${encodeURIComponent(name)}`);
    if (body === void 0) return void 0;
    const kind = body["type"] === "Organization" ? "organization" : body["type"] === "User" ? "user" : void 0;
    if (typeof body["id"] !== "number" || kind === void 0) throw new Error(`GitHub account ${name}: unexpected answer`);
    return { id: body["id"], kind };
  }
  /**
   * GitHub answers a renamed repository with a redirect; `fetch` follows it, so the answer is the
   * repository the name leads to now. The caller compares numeric ids, which survive a rename.
   */
  async findRepository(owner, name) {
    const body = await this.getJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
    if (body === void 0) return void 0;
    const ownerId = asObject(body["owner"])["id"];
    if (typeof body["id"] !== "number" || typeof ownerId !== "number") {
      throw new Error(`GitHub repository ${owner}/${name}: unexpected answer`);
    }
    return { id: body["id"], ownerId };
  }
  async resolveTag(owner, repository, tag) {
    const repo = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
    const ref = await this.getJson(`${repo}/git/ref/tags/${encodeTagPath(tag)}`);
    if (ref === void 0) return void 0;
    let target = asObject(ref["object"]);
    for (let level = 0; level < MAX_TAG_LEVELS; level += 1) {
      const sha = target["sha"];
      if (typeof sha !== "string") throw new Error(`GitHub tag ${tag}: unexpected answer`);
      if (target["type"] === "commit") return sha;
      if (target["type"] !== "tag") throw new Error(`GitHub tag ${tag} names a ${String(target["type"])}, not a commit`);
      const annotated = await this.getJson(`${repo}/git/tags/${sha}`);
      if (annotated === void 0) return void 0;
      target = asObject(annotated["object"]);
    }
    throw new Error(`GitHub tag ${tag} is nested more than ${MAX_TAG_LEVELS} levels deep`);
  }
  async getJson(path) {
    const response = await this.options.fetch(`${API}${path}`, { headers: this.headers(), redirect: "follow" });
    if (response.status === 404) return void 0;
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`GitHub ${path}: status ${response.status}: ${text.slice(0, EXCERPT_LENGTH)}`);
    }
    return asObject(JSON.parse(text));
  }
  headers() {
    return githubHeaders(this.options.token);
  }
};
function githubHeaders(token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "actus-registry"
  };
  if (token !== void 0) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}
function encodeTagPath(tag) {
  return tag.split("/").map(encodeURIComponent).join("/");
}

// src/github/pull-request.ts
var API2 = "https://api.github.com";
var EXCERPT_LENGTH2 = 300;
function fieldsOf(value) {
  return typeof value === "object" && value !== null ? value : {};
}
async function findPullRequestDetails(options, repository, number) {
  const path = `/repos/${repository}/pulls/${number}`;
  const response = await options.fetch(`${API2}${path}`, { headers: githubHeaders(options.token), redirect: "follow" });
  const answer = await response.text();
  if (!response.ok) throw new Error(`GitHub ${path}: status ${response.status}: ${answer.slice(0, EXCERPT_LENGTH2)}`);
  const fields = fieldsOf(JSON.parse(answer));
  const user = fieldsOf(fields["user"]);
  const { id, login, type, body } = { id: user["id"], login: user["login"], type: user["type"], body: fields["body"] };
  if (fields["number"] !== number || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`GitHub ${path}: unexpected answer`);
  }
  const text = (value) => typeof value === "string" ? value : "";
  return { authorId: id, login: text(login), type: text(type), body: text(body) };
}

// src/rebuild/child-environment.ts
function childEnvironment(parent, extra = {}) {
  const kept = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== void 0 && !name.startsWith("GIT_")) kept[name] = value;
  }
  return { ...kept, GIT_TERMINAL_PROMPT: "0", ...extra };
}

// src/rebuild/process-rebuilder.ts
import { mkdir, mkdtemp, readFile as readFile3, rm, stat } from "node:fs/promises";
import { join as join3, resolve as resolve2, sep } from "node:path";
import { pathToFileURL } from "node:url";

// src/rebuild/process-runner.ts
import { execFile } from "node:child_process";
var EXCERPT_LENGTH3 = 500;
var TIMEOUT_MILLISECONDS = 10 * 60 * 1e3;
var MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
function stderrExcerpt(stderr) {
  const trimmed = stderr.trim();
  return trimmed.length <= EXCERPT_LENGTH3 ? trimmed : `...${trimmed.slice(-EXCERPT_LENGTH3)}`;
}
var ExecProcessRunner = class {
  run(command) {
    return new Promise((resolve4, reject) => {
      const options = { cwd: command.cwd, env: { ...command.env }, timeout: TIMEOUT_MILLISECONDS, maxBuffer: MAX_OUTPUT_BYTES };
      execFile(command.file, [...command.args], options, (error, stdout, stderr) => {
        if (error === null) {
          resolve4(stdout);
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
    const config = parseRegistryConfig(await readFile3(join3(this.options.baseIndexDirectory, "config.json")));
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
  const text = decodeUtf8(new Uint8Array(await readFile3(path)));
  if (text === void 0) throw new Error(`${path} is not valid UTF-8`);
  return text;
}

// src/actions/verify/author.ts
async function resolvePullRequest(env, fetchFunction, token) {
  if (env["GITHUB_EVENT_NAME"] !== "merge_group") return readPullRequestDetails(env);
  const repository = env["GITHUB_REPOSITORY"];
  if (repository === void 0 || !/^[A-Za-z0-9-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY is not set to owner/name");
  }
  const number = await readQueuedPullRequestNumber(env);
  return findPullRequestDetails({ fetch: fetchFunction, ...token === void 0 ? {} : { token } }, repository, number);
}

// src/verify/compare.ts
function readObject(text) {
  try {
    const json = JSON.parse(text);
    const isObject = typeof json === "object" && json !== null && !Array.isArray(json);
    return isObject ? json : void 0;
  } catch {
    return void 0;
  }
}
function show(value) {
  return value === void 0 ? "(absent)" : JSON.stringify(value);
}
function compareRebuilt(comparison) {
  const { fieldPrefix, path, expected, actual } = comparison;
  if (expected === actual) return [];
  const expectedFields = readObject(expected);
  const actualFields = readObject(actual);
  const names = Object.keys({ ...expectedFields, ...actualFields }).sort();
  const differing = names.filter((name) => show(expectedFields?.[name]) !== show(actualFields?.[name]));
  if (expectedFields === void 0 || actualFields === void 0 || differing.length === 0) {
    const message = `${path} differs from what the registry built; expected ${expected}`;
    return [finding("REBUILD_MISMATCH", message, { path, field: `${fieldPrefix}(whole text)`, expected, actual })];
  }
  return differing.map((name) => {
    const message = `${path}: field ${fieldPrefix}${name} is ${show(actualFields[name])}; the registry built ${show(expectedFields[name])}`;
    return finding("REBUILD_MISMATCH", message, {
      path,
      field: `${fieldPrefix}${name}`,
      expected: show(expectedFields[name]),
      actual: show(actualFields[name])
    });
  });
}

// src/verify/verify.ts
function report(findings, publication, kind = "publication") {
  const named = publication && { package: publication.indexLine.name, version: publication.version };
  return { kind, passed: findings.length === 0, findings, ...named ? { publication: named } : {} };
}
async function rebuildFindings(publication, rebuilder) {
  const { owner, packageName, version, provenance, indexLine } = publication;
  const fullName = `${owner}/${packageName}`;
  try {
    const rebuilt = await rebuilder.rebuild({
      repository: provenance.repository,
      commit: provenance.commit,
      directory: provenance.directory,
      package: fullName,
      version
    });
    return [
      ...compareRebuilt({ fieldPrefix: "", path: `index/${fullName}`, expected: rebuilt.indexLine, actual: indexLine.raw }),
      ...compareRebuilt({
        fieldPrefix: "provenance.",
        path: `provenance/${fullName}/${version}.json`,
        expected: rebuilt.provenance.trimEnd(),
        actual: formatProvenance(provenance).trimEnd()
      })
    ];
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [finding("REBUILD_FAILED", `the registry could not build ${fullName} ${version} from commit ${provenance.commit}: ${reason}`)];
  }
}
async function publisherFindings(input, publication) {
  const { owner, account, binding } = publication;
  if (!isRegistryAppAuthor(input.author, input.registryAppLogin)) {
    return checkIdentity({ owner, record: account, authorId: input.authorId, github: input.github });
  }
  const line = parsePublisherLine(input.author?.body ?? "");
  if (line === void 0) {
    const message = "the pull request is the registry App's, but its body does not end with Publisher: github:<id> or Publisher: github-workflow:<id>";
    return [finding("PUBLISHER_LINE_INVALID", message)];
  }
  if (line.kind === "github") return checkIdentity({ owner, record: account, authorId: line.accountId, github: input.github });
  return checkWorkflowPublisher({ owner, record: account, binding, repositoryId: line.repositoryId, github: input.github });
}
async function yankFindings(input, owner, account) {
  let publisherId = input.authorId;
  if (isRegistryAppAuthor(input.author, input.registryAppLogin)) {
    const line = parsePublisherLine(input.author?.body ?? "");
    if (line === void 0) {
      const message = "the pull request is the registry App's, but its body does not end with Publisher: github:<id>";
      return [finding("PUBLISHER_LINE_INVALID", message)];
    }
    if (line.kind === "github-workflow") {
      return [finding("YANK_NOT_A_PERSON", "a yank is the decision of a person; a workflow cannot yank", { path: `accounts/${owner}` })];
    }
    publisherId = line.accountId;
  }
  const findings = await checkOwnerAccount({ owner, record: account, authorId: publisherId, github: input.github });
  if (!mayActForOwner(account, publisherId)) {
    const message = `account ${publisherId} may not yank for ${owner}: it is not the owner account, nor a publisher the organization lists`;
    findings.push(finding("AUTHOR_NOT_ALLOWED", message, { path: `accounts/${owner}` }));
  }
  return findings;
}
async function verifyYank(input, yank, trees) {
  if (yank === void 0) return { kind: "yank", passed: false, findings: trees };
  const findings = await yankFindings(input, yank.owner, yank.account);
  const publication = { package: `${yank.owner}/${yank.packageName}`, version: yank.version };
  return { kind: "yank", passed: findings.length === 0, findings, publication };
}
async function verifyPublication(input) {
  const inspection = inspectPublication(input.base, input.head);
  if (inspection.kind === "maintenance") return report([], void 0, "maintenance");
  if (inspection.kind === "yank") return verifyYank(input, inspection.yank, inspection.findings);
  const publication = inspection.publication;
  if (publication === void 0) return report(inspection.findings);
  const { owner, packageName, version, account, binding, provenance } = publication;
  const identity = await publisherFindings(input, publication);
  const source = await checkSource({ owner, packageName, version, account, binding, provenance, github: input.github });
  if (identity.length + source.length > 0) return report([...identity, ...source], publication);
  return report(await rebuildFindings(publication, input.rebuilder), publication);
}

// src/actions/verify/run.ts
var MAINTENANCE_SENTENCE = "No publication: a maintenance change. A maintainer reviews it before the merge.";
function findingRow(item) {
  const where = item.path === void 0 ? "" : item.path;
  return `| \`${item.code}\` | ${markdownText(where)} | ${markdownText(item.message)} |`;
}
function summarizeYank(report2, publication) {
  if (report2.passed) return `## Yank check passed${publication}

No finding.
`;
  const rows = report2.findings.map(findingRow);
  return [`## Yank check failed${publication}`, "", "| Code | File | Finding |", "| --- | --- | --- |", ...rows, ""].join("\n");
}
function summarize(report2) {
  if (report2.kind === "maintenance") return `## ${MAINTENANCE_SENTENCE}
`;
  const publication = report2.publication === void 0 ? "" : ` for ${markdownText(`${report2.publication.package} ${report2.publication.version}`)}`;
  if (report2.kind === "yank") return summarizeYank(report2, publication);
  if (report2.passed) return `## Publication check passed${publication}

No finding.
`;
  const rows = report2.findings.map(findingRow);
  return [`## Publication check failed${publication}`, "", "| Code | File | Finding |", "| --- | --- | --- |", ...rows, ""].join("\n");
}
async function runVerifyAction(options) {
  const base = await readCheckout(options.baseDirectory, "everything");
  const head = await readCheckout(options.headDirectory, "everything");
  const report2 = await verifyPublication({ base, head, authorId: options.authorId, ...options.author === void 0 ? {} : { author: options.author }, ...options.registryAppLogin === void 0 ? {} : { registryAppLogin: options.registryAppLogin }, github: options.github, rebuilder: options.rebuilder });
  const lines = report2.kind === "maintenance" ? [MAINTENANCE_SENTENCE] : report2.findings.map((item) => `${item.code}: ${item.message}`);
  return { passed: report2.passed, summary: summarize(report2), lines, outputs: { passed: String(report2.passed), kind: report2.kind } };
}

// src/actions/verify/environment.ts
async function verifyFromEnvironment(env) {
  const baseDirectory = resolve3(requireInput(env, "base"));
  const token = readInput(env, "github-token");
  const registryAppLogin = readInput(env, "registry-app-login");
  const rebuilder = new ProcessRebuilder({
    actusBinary: resolve3(requireInput(env, "actus")),
    baseIndexDirectory: baseDirectory,
    workRoot: workDirectory(env),
    environment: rebuildEnvironment(env)
  });
  try {
    const pullRequest = await resolvePullRequest(env, fetch, token);
    return await runVerifyAction({
      baseDirectory,
      headDirectory: resolve3(requireInput(env, "head")),
      authorId: pullRequest.authorId,
      author: pullRequest,
      ...registryAppLogin === void 0 ? {} : { registryAppLogin },
      github: new HttpGitHubDirectory({ fetch, ...token === void 0 ? {} : { token } }),
      rebuilder
    });
  } finally {
    await rebuilder.dispose();
  }
}

// src/actions/verify/main.ts
process.exitCode = await runAction(process.env, verifyFromEnvironment);
