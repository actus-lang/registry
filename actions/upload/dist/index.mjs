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

// src/actions/upload/environment.ts
import { readFile as readFile4 } from "node:fs/promises";
import { join as join3, resolve as resolve2 } from "node:path";

// src/stores/directory-store.ts
import { mkdir, readFile as readFile2, stat, writeFile } from "node:fs/promises";
import { dirname, join as join2 } from "node:path";

// src/stores/key.ts
var SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
function storeKeySegments(key) {
  const segments = key.split("/");
  const plain = segments.every((segment) => SAFE_SEGMENT.test(segment) && segment !== "." && segment !== "..");
  if (!plain) throw new Error(`invalid store key "${key}"`);
  return segments;
}

// src/stores/store.ts
var ArchiveExistsError = class extends Error {
  constructor(key) {
    super(`archive ${key} already exists and is never overwritten`);
    this.key = key;
    this.name = "ArchiveExistsError";
  }
  key;
};

// src/stores/directory-store.ts
function isMissingFile(error) {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
var DirectoryStore = class {
  constructor(root) {
    this.root = root;
  }
  root;
  async putArchive(key, bytes) {
    const path = await this.prepare(key);
    try {
      await writeFile(path, bytes, { flag: "wx" });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "EEXIST") throw new ArchiveExistsError(key);
      throw error;
    }
  }
  async putFile(key, bytes) {
    await writeFile(await this.prepare(key), bytes);
  }
  async has(key) {
    try {
      return (await stat(this.pathOf(key))).isFile();
    } catch (error) {
      if (isMissingFile(error)) return false;
      throw error;
    }
  }
  async get(key) {
    try {
      return new Uint8Array(await readFile2(this.pathOf(key)));
    } catch (error) {
      if (isMissingFile(error)) return void 0;
      throw error;
    }
  }
  async prepare(key) {
    const path = this.pathOf(key);
    await mkdir(dirname(path), { recursive: true });
    return path;
  }
  /** A key may not leave the root (see `storeKeySegments`). */
  pathOf(key) {
    return join2(this.root, ...storeKeySegments(key));
  }
};

// node_modules/aws4fetch/dist/aws4fetch.esm.mjs
var encoder2 = new TextEncoder();
var HOST_SERVICES = {
  appstream2: "appstream",
  cloudhsmv2: "cloudhsm",
  email: "ses",
  marketplace: "aws-marketplace",
  mobile: "AWSMobileHubService",
  pinpoint: "mobiletargeting",
  queue: "sqs",
  "git-codecommit": "codecommit",
  "mturk-requester-sandbox": "mturk-requester",
  "personalize-runtime": "personalize"
};
var UNSIGNABLE_HEADERS = /* @__PURE__ */ new Set([
  "authorization",
  "content-type",
  "content-length",
  "user-agent",
  "presigned-expires",
  "expect",
  "x-amzn-trace-id",
  "range",
  "connection"
]);
var AwsClient = class {
  constructor({ accessKeyId, secretAccessKey, sessionToken, service, region, cache, retries, initRetryMs }) {
    if (accessKeyId == null) throw new TypeError("accessKeyId is a required option");
    if (secretAccessKey == null) throw new TypeError("secretAccessKey is a required option");
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    this.service = service;
    this.region = region;
    this.cache = cache || /* @__PURE__ */ new Map();
    this.retries = retries != null ? retries : 10;
    this.initRetryMs = initRetryMs || 50;
  }
  async sign(input, init) {
    if (input instanceof Request) {
      const { method, url, headers, body } = input;
      init = Object.assign({ method, url, headers }, init);
      if (init.body == null && headers.has("Content-Type")) {
        init.body = body != null && headers.has("X-Amz-Content-Sha256") ? body : await input.clone().arrayBuffer();
      }
      input = url;
    }
    const signer = new AwsV4Signer(Object.assign({ url: input.toString() }, init, this, init && init.aws));
    const signed = Object.assign({}, init, await signer.sign());
    delete signed.aws;
    try {
      return new Request(signed.url.toString(), signed);
    } catch (e) {
      if (e instanceof TypeError) {
        return new Request(signed.url.toString(), Object.assign({ duplex: "half" }, signed));
      }
      throw e;
    }
  }
  async fetch(input, init) {
    for (let i = 0; i <= this.retries; i++) {
      const fetched = fetch(await this.sign(input, init));
      if (i === this.retries) {
        return fetched;
      }
      const res = await fetched;
      if (res.status < 500 && res.status !== 429) {
        return res;
      }
      await new Promise((resolve3) => setTimeout(resolve3, Math.random() * this.initRetryMs * Math.pow(2, i)));
    }
    throw new Error("An unknown error occurred, ensure retries is not negative");
  }
};
var AwsV4Signer = class {
  constructor({ method, url, headers, body, accessKeyId, secretAccessKey, sessionToken, service, region, cache, datetime, signQuery, appendSessionToken, allHeaders, singleEncode }) {
    if (url == null) throw new TypeError("url is a required option");
    if (accessKeyId == null) throw new TypeError("accessKeyId is a required option");
    if (secretAccessKey == null) throw new TypeError("secretAccessKey is a required option");
    this.method = method || (body ? "POST" : "GET");
    this.url = new URL(url);
    this.headers = new Headers(headers || {});
    this.body = body;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    let guessedService, guessedRegion;
    if (!service || !region) {
      [guessedService, guessedRegion] = guessServiceRegion(this.url, this.headers);
    }
    this.service = service || guessedService || "";
    this.region = region || guessedRegion || "us-east-1";
    this.cache = cache || /* @__PURE__ */ new Map();
    this.datetime = datetime || (/* @__PURE__ */ new Date()).toISOString().replace(/[:-]|\.\d{3}/g, "");
    this.signQuery = signQuery;
    this.appendSessionToken = appendSessionToken || this.service === "iotdevicegateway";
    this.headers.delete("Host");
    if (this.service === "s3" && !this.signQuery && !this.headers.has("X-Amz-Content-Sha256")) {
      this.headers.set("X-Amz-Content-Sha256", "UNSIGNED-PAYLOAD");
    }
    const params = this.signQuery ? this.url.searchParams : this.headers;
    params.set("X-Amz-Date", this.datetime);
    if (this.sessionToken && !this.appendSessionToken) {
      params.set("X-Amz-Security-Token", this.sessionToken);
    }
    this.signableHeaders = ["host", ...this.headers.keys()].filter((header) => allHeaders || !UNSIGNABLE_HEADERS.has(header)).sort();
    this.signedHeaders = this.signableHeaders.join(";");
    this.canonicalHeaders = this.signableHeaders.map((header) => header + ":" + (header === "host" ? this.url.host : (this.headers.get(header) || "").replace(/\s+/g, " "))).join("\n");
    this.credentialString = [this.datetime.slice(0, 8), this.region, this.service, "aws4_request"].join("/");
    if (this.signQuery) {
      if (this.service === "s3" && !params.has("X-Amz-Expires")) {
        params.set("X-Amz-Expires", "86400");
      }
      params.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
      params.set("X-Amz-Credential", this.accessKeyId + "/" + this.credentialString);
      params.set("X-Amz-SignedHeaders", this.signedHeaders);
    }
    if (this.service === "s3") {
      try {
        this.encodedPath = decodeURIComponent(this.url.pathname.replace(/\+/g, " "));
      } catch (e) {
        this.encodedPath = this.url.pathname;
      }
    } else {
      this.encodedPath = this.url.pathname.replace(/\/+/g, "/");
    }
    if (!singleEncode) {
      this.encodedPath = encodeURIComponent(this.encodedPath).replace(/%2F/g, "/");
    }
    this.encodedPath = encodeRfc3986(this.encodedPath);
    const seenKeys = /* @__PURE__ */ new Set();
    this.encodedSearch = [...this.url.searchParams].filter(([k]) => {
      if (!k) return false;
      if (this.service === "s3") {
        if (seenKeys.has(k)) return false;
        seenKeys.add(k);
      }
      return true;
    }).map((pair) => pair.map((p) => encodeRfc3986(encodeURIComponent(p)))).sort(([k1, v1], [k2, v2]) => k1 < k2 ? -1 : k1 > k2 ? 1 : v1 < v2 ? -1 : v1 > v2 ? 1 : 0).map((pair) => pair.join("=")).join("&");
  }
  async sign() {
    if (this.signQuery) {
      this.url.searchParams.set("X-Amz-Signature", await this.signature());
      if (this.sessionToken && this.appendSessionToken) {
        this.url.searchParams.set("X-Amz-Security-Token", this.sessionToken);
      }
    } else {
      this.headers.set("Authorization", await this.authHeader());
    }
    return {
      method: this.method,
      url: this.url,
      headers: this.headers,
      body: this.body
    };
  }
  async authHeader() {
    return [
      "AWS4-HMAC-SHA256 Credential=" + this.accessKeyId + "/" + this.credentialString,
      "SignedHeaders=" + this.signedHeaders,
      "Signature=" + await this.signature()
    ].join(", ");
  }
  async signature() {
    const date = this.datetime.slice(0, 8);
    const cacheKey = [this.secretAccessKey, date, this.region, this.service].join();
    let kCredentials = this.cache.get(cacheKey);
    if (!kCredentials) {
      const kDate = await hmac("AWS4" + this.secretAccessKey, date);
      const kRegion = await hmac(kDate, this.region);
      const kService = await hmac(kRegion, this.service);
      kCredentials = await hmac(kService, "aws4_request");
      this.cache.set(cacheKey, kCredentials);
    }
    return buf2hex(await hmac(kCredentials, await this.stringToSign()));
  }
  async stringToSign() {
    return [
      "AWS4-HMAC-SHA256",
      this.datetime,
      this.credentialString,
      buf2hex(await hash(await this.canonicalString()))
    ].join("\n");
  }
  async canonicalString() {
    return [
      this.method.toUpperCase(),
      this.encodedPath,
      this.encodedSearch,
      this.canonicalHeaders + "\n",
      this.signedHeaders,
      await this.hexBodyHash()
    ].join("\n");
  }
  async hexBodyHash() {
    let hashHeader = this.headers.get("X-Amz-Content-Sha256") || (this.service === "s3" && this.signQuery ? "UNSIGNED-PAYLOAD" : null);
    if (hashHeader == null) {
      if (this.body && typeof this.body !== "string" && !("byteLength" in this.body)) {
        throw new Error("body must be a string, ArrayBuffer or ArrayBufferView, unless you include the X-Amz-Content-Sha256 header");
      }
      hashHeader = buf2hex(await hash(this.body || ""));
    }
    return hashHeader;
  }
};
async function hmac(key, string) {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    typeof key === "string" ? encoder2.encode(key) : key,
    { name: "HMAC", hash: { name: "SHA-256" } },
    false,
    ["sign"]
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder2.encode(string));
}
async function hash(content) {
  return crypto.subtle.digest("SHA-256", typeof content === "string" ? encoder2.encode(content) : content);
}
var HEX_CHARS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "a", "b", "c", "d", "e", "f"];
function buf2hex(arrayBuffer) {
  const buffer = new Uint8Array(arrayBuffer);
  let out = "";
  for (let idx = 0; idx < buffer.length; idx++) {
    const n = buffer[idx];
    out += HEX_CHARS[n >>> 4 & 15];
    out += HEX_CHARS[n & 15];
  }
  return out;
}
function encodeRfc3986(urlEncodedStr) {
  return urlEncodedStr.replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
function guessServiceRegion(url, headers) {
  const { hostname, pathname } = url;
  if (hostname.endsWith(".on.aws")) {
    const match2 = hostname.match(/^[^.]{1,63}\.lambda-url\.([^.]{1,63})\.on\.aws$/);
    return match2 != null ? ["lambda", match2[1] || ""] : ["", ""];
  }
  if (hostname.endsWith(".r2.cloudflarestorage.com")) {
    return ["s3", "auto"];
  }
  if (hostname.endsWith(".backblazeb2.com")) {
    const match2 = hostname.match(/^(?:[^.]{1,63}\.)?s3\.([^.]{1,63})\.backblazeb2\.com$/);
    return match2 != null ? ["s3", match2[1] || ""] : ["", ""];
  }
  const match = hostname.replace("dualstack.", "").match(/([^.]{1,63})\.(?:([^.]{0,63})\.)?amazonaws\.com(?:\.cn)?$/);
  let service = match && match[1] || "";
  let region = match && match[2];
  if (region === "us-gov") {
    region = "us-gov-west-1";
  } else if (region === "s3" || region === "s3-accelerate") {
    region = "us-east-1";
    service = "s3";
  } else if (service === "iot") {
    if (hostname.startsWith("iot.")) {
      service = "execute-api";
    } else if (hostname.startsWith("data.jobs.iot.")) {
      service = "iot-jobs-data";
    } else {
      service = pathname === "/mqtt" ? "iotdevicegateway" : "iotdata";
    }
  } else if (service === "autoscaling") {
    const targetPrefix = (headers.get("X-Amz-Target") || "").split(".")[0];
    if (targetPrefix === "AnyScaleFrontendService") {
      service = "application-autoscaling";
    } else if (targetPrefix === "AnyScaleScalingPlannerFrontendService") {
      service = "autoscaling-plans";
    }
  } else if (region == null && service.startsWith("s3-")) {
    region = service.slice(3).replace(/^fips-|^external-1/, "");
    service = "s3";
  } else if (service.endsWith("-fips")) {
    service = service.slice(0, -5);
  } else if (region && /-\d$/.test(service) && !/-\d$/.test(region)) {
    [service, region] = [region, service];
  }
  return [HOST_SERVICES[service] || service, region || ""];
}

// src/stores/s3.ts
var EXCERPT_LENGTH = 300;
var ARCHIVE_CACHE = "public, max-age=31536000, immutable";
var FILE_CACHE = "public, max-age=60";
var S3Store = class {
  constructor(options) {
    this.options = options;
    this.client = new AwsClient({
      accessKeyId: options.accessKeyId,
      secretAccessKey: options.secretAccessKey,
      service: "s3",
      region: options.region ?? "auto"
    });
    this.base = `${options.endpoint.replace(/\/+$/, "")}/${encodeURIComponent(options.bucket)}`;
  }
  options;
  client;
  base;
  /**
   * A conditional PUT (`If-None-Match: *`). An archive that already exists is `ArchiveExistsError`
   * in both ways a bucket refuses it: 412 (the precondition failed) and 409 with the S3 error code
   * `ObjectLockedByBucketPolicy` (Cloudflare R2 answers so for an object under a bucket lock rule,
   * before it looks at the precondition). Any other 409 is an ordinary failure.
   */
  async putArchive(key, bytes) {
    const response = await this.send("PUT", key, bytes, {
      "Content-Type": "application/x-tar",
      "Cache-Control": ARCHIVE_CACHE,
      "If-None-Match": "*"
    });
    if (response.status === 412) throw new ArchiveExistsError(key);
    if (response.status === 409 && await isLockedByBucketPolicy(response)) throw new ArchiveExistsError(key);
    await expectOk(response, "PUT", key);
  }
  async putFile(key, bytes) {
    const contentType = key === "config.json" ? "application/json" : "text/plain; charset=utf-8";
    const response = await this.send("PUT", key, bytes, { "Content-Type": contentType, "Cache-Control": FILE_CACHE });
    await expectOk(response, "PUT", key);
  }
  async has(key) {
    const response = await this.send("HEAD", key);
    if (response.status === 404) return false;
    await expectOk(response, "HEAD", key);
    return true;
  }
  async get(key) {
    const response = await this.send("GET", key);
    if (response.status === 404) return void 0;
    await expectOk(response, "GET", key);
    return new Uint8Array(await response.arrayBuffer());
  }
  /** `aws4fetch` signs the request; the injected `fetch` sends it (the library itself only calls the global one). */
  async send(method, key, body, headers = {}) {
    const path = storeKeySegments(key).map(encodeURIComponent).join("/");
    const init = { method, headers, ...body === void 0 ? {} : { body } };
    return this.options.fetch(await this.client.sign(`${this.base}/${path}`, init));
  }
};
async function isLockedByBucketPolicy(response) {
  const code = /<Code>\s*([^<]*?)\s*<\/Code>/.exec(await response.clone().text())?.[1];
  return code === "ObjectLockedByBucketPolicy";
}
async function expectOk(response, method, key) {
  if (response.ok) return;
  const text = method === "HEAD" ? "" : await response.text();
  throw new Error(`S3 ${method} ${key}: status ${response.status}: ${text.slice(0, EXCERPT_LENGTH)}`);
}

// src/stores/config.ts
var STORE_NAME = /^[a-z][a-z0-9-]*$/;
function exactKeys(fields, keys) {
  return Object.keys(fields).sort().join(",") === [...keys].sort().join(",");
}
function readEntry2(entry, position) {
  const where = `stores[${position}]`;
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return refused(`${where} must be an object`);
  const fields = entry;
  const { name, kind } = fields;
  if (typeof name !== "string" || !STORE_NAME.test(name)) {
    return refused(`${where}.name must be lower case letters, digits and hyphens, starting with a letter`);
  }
  if (kind === "s3" && exactKeys(fields, ["name", "kind", "endpoint", "bucket"])) {
    const { endpoint, bucket } = fields;
    if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) return refused(`${where}.endpoint must be an https:// URL`);
    if (typeof bucket !== "string" || bucket === "") return refused(`${where}.bucket must be a bucket name`);
    return parsed({ name, kind, endpoint, bucket });
  }
  if (kind === "directory" && exactKeys(fields, ["name", "kind", "path"])) {
    const { path } = fields;
    return typeof path === "string" && path !== "" ? parsed({ name, kind, path }) : refused(`${where}.path must be a directory path`);
  }
  return refused(`${where} must be {"name","kind":"s3","endpoint","bucket"} or {"name","kind":"directory","path"}`);
}
function parseStoresConfig(bytes) {
  const text = decodeUtf8(bytes);
  if (text === void 0) return refused("stores.json is not valid UTF-8");
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("stores.json is not JSON");
  }
  const isObject = typeof json === "object" && json !== null && !Array.isArray(json);
  const list = isObject ? json["stores"] : void 0;
  if (!isObject || !exactKeys(json, ["stores"]) || !Array.isArray(list) || list.length === 0) {
    return refused('stores.json must be {"stores":[...]} with at least one store');
  }
  const stores = [];
  for (const [position, entry] of list.entries()) {
    const store = readEntry2(entry, position);
    if (!store.ok) return store;
    if (stores.some((other) => other.name === store.value.name)) return refused(`store name "${store.value.name}" appears twice`);
    stores.push(store.value);
  }
  return parsed(stores);
}
function credentialVariable(name, part) {
  return `REGISTRY_STORE_${name.toUpperCase().replaceAll("-", "_")}_${part}`;
}
function requiredVariable(env, variable) {
  const value = env[variable];
  if (value === void 0 || value === "") throw new Error(`the environment variable ${variable} is not set`);
  return value;
}
function buildStores(configs, env, fetchFunction) {
  return configs.map((config) => {
    if (config.kind === "directory") return { name: config.name, store: new DirectoryStore(config.path) };
    const store = new S3Store({
      endpoint: config.endpoint,
      bucket: config.bucket,
      accessKeyId: requiredVariable(env, credentialVariable(config.name, "ACCESS_KEY_ID")),
      secretAccessKey: requiredVariable(env, credentialVariable(config.name, "SECRET_ACCESS_KEY")),
      fetch: fetchFunction
    });
    return { name: config.name, store };
  });
}

// src/actions/upload/run.ts
import { lstat as lstat2 } from "node:fs/promises";
import { resolve, sep } from "node:path";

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

// src/upload/run.ts
import { readFile as readFile3 } from "node:fs/promises";
async function readArchive(publication, key, archives) {
  const path = archives.get(key);
  if (path === void 0) throw new Error(`no archive was built for ${publication.owner}/${publication.name} ${publication.version} (key ${key})`);
  const bytes = new Uint8Array(await readFile3(path));
  const actual = sha256Checksum(bytes);
  if (actual !== publication.sha256) {
    throw new Error(`the archive for ${publication.owner}/${publication.name} ${publication.version} has ${actual}, the index line says ${publication.sha256}`);
  }
  return { key, bytes };
}
async function putArchiveOnce(store, archive) {
  try {
    await store.store.putArchive(archive.key, archive.bytes);
    return { store: store.name, key: archive.key, outcome: "written" };
  } catch (error) {
    if (!(error instanceof ArchiveExistsError)) throw error;
  }
  const stored = await store.store.get(archive.key);
  if (stored === void 0 || sha256Checksum(stored) !== sha256Checksum(archive.bytes)) {
    throw new Error(`store ${store.name} holds a different archive under ${archive.key}; an archive is never overwritten`);
  }
  return { store: store.name, key: archive.key, outcome: "already-present" };
}
async function putTreeFile(store, name, key, bytes) {
  await store.putFile(key, bytes);
  return { store: name, key, outcome: "written" };
}
function filePaths(plan) {
  const paths = [
    ...plan.publications.flatMap((publication) => [publication.indexPath, publication.ownersPath]),
    ...plan.yanks.map((yank) => yank.indexPath)
  ];
  return [...new Set(paths)].sort();
}
async function runUpload(input) {
  const config = parseRegistryConfig(input.configJson);
  if (!config.ok) throw new Error(config.message);
  const archives = [];
  for (const publication of input.plan.publications) {
    const key = archiveKey(config.value.dl, { owner: publication.owner, name: publication.name, version: publication.version }, input.baseUrl);
    archives.push(await readArchive(publication, key, input.archives));
  }
  const files = filePaths(input.plan).map((path) => ({ key: path, bytes: input.afterTree.get(path) }));
  const missing = files.find((file) => file.bytes === void 0);
  if (missing !== void 0) throw new Error(`the merged tree has no ${missing.key}`);
  const writes = [];
  for (const store of input.stores) {
    for (const archive of archives) writes.push(await putArchiveOnce(store, archive));
    for (const file of files) writes.push(await putTreeFile(store.store, store.name, file.key, file.bytes ?? new Uint8Array()));
    writes.push(await putTreeFile(store.store, store.name, "config.json", input.configJson));
  }
  return { writes };
}

// src/actions/upload/run.ts
async function archivesOf(plan, dl, options) {
  const archives = /* @__PURE__ */ new Map();
  const root = resolve(options.archivesDirectory);
  for (const publication of plan.publications) {
    const key = archiveKey(dl, { owner: publication.owner, name: publication.name, version: publication.version }, options.baseUrl);
    const path = resolve(root, ...key.split("/"));
    if (!path.startsWith(root + sep)) throw new Error(`the archive key ${key} leaves the archives directory`);
    const entry = await lstat2(path).catch(() => void 0);
    if (entry?.isSymbolicLink() === true) throw new Error(`${key} in the archives directory is a symbolic link`);
    if (entry?.isFile() === true) archives.set(key, path);
  }
  return archives;
}
async function runUploadAction(options) {
  const before = await readCheckout(options.beforeDirectory);
  const after = await readCheckout(options.afterDirectory);
  const plan = planUpload(before, after);
  const configJson = after.get("config.json");
  if (configJson === void 0) throw new Error("the merged tree has no config.json");
  const config = parseRegistryConfig(configJson);
  if (!config.ok) throw new Error(config.message);
  const archives = await archivesOf(plan, config.value.dl, options);
  const report = await runUpload({ plan, archives, stores: options.stores, afterTree: after, configJson, ...options.baseUrl === void 0 ? {} : { baseUrl: options.baseUrl } });
  const rows = report.writes.map((write) => `| ${markdownText(write.store)} | ${markdownText(write.key)} | ${write.outcome} |`);
  const summary = ["## Upload", "", "| Store | Key | Outcome |", "| --- | --- | --- |", ...rows, ""].join("\n");
  const lines = report.writes.map((write) => `${write.outcome} ${write.store} ${write.key}`);
  return { passed: true, summary, lines, outputs: { written: String(report.writes.filter((write) => write.outcome === "written").length) } };
}

// src/actions/upload/environment.ts
async function uploadFromEnvironment(env) {
  const afterDirectory = resolve2(requireInput(env, "after"));
  const configs = parseStoresConfig(new Uint8Array(await readFile4(join3(afterDirectory, "stores.json"))));
  if (!configs.ok) throw new Error(configs.message);
  const baseUrl = readInput(env, "base-url");
  return runUploadAction({
    beforeDirectory: resolve2(requireInput(env, "before")),
    afterDirectory,
    archivesDirectory: resolve2(requireInput(env, "archives")),
    stores: buildStores(configs.value, env, fetch),
    ...baseUrl === void 0 ? {} : { baseUrl }
  });
}

// src/actions/upload/main.ts
process.exitCode = await runAction(process.env, uploadFromEnvironment);
/*! Bundled license information:

aws4fetch/dist/aws4fetch.esm.mjs:
  (**
   * @license MIT <https://opensource.org/licenses/MIT>
   * @copyright Michael Hart 2024
   *)
*/
