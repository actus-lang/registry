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

// src/finding/finding.ts
function parsed(value) {
  return { ok: true, value };
}
function refused(message) {
  return { ok: false, message };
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

// src/publication/index-append.ts
var NO_BYTES = new Uint8Array(0);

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

// src/actions/publish/environment.ts
import { tmpdir } from "node:os";
import { isAbsolute, resolve } from "node:path";

// src/rebuild/child-environment.ts
function childEnvironment(parent, extra = {}) {
  const kept = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== void 0 && !name.startsWith("GIT_")) kept[name] = value;
  }
  return { ...kept, GIT_TERMINAL_PROMPT: "0", ...extra };
}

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
    return new Promise((resolve2, reject) => {
      const options = { cwd: command.cwd, env: { ...command.env }, timeout: TIMEOUT_MILLISECONDS, maxBuffer: MAX_OUTPUT_BYTES };
      execFile(command.file, [...command.args], options, (error, stdout, stderr) => {
        if (error === null) {
          resolve2(stdout);
          return;
        }
        const reason = stderr.trim() === "" ? error.message : stderrExcerpt(stderr);
        reject(new Error(`${command.label} failed: ${reason}`));
      });
    });
  }
};

// src/actions/publish/oidc-token.ts
var REGISTRY_AUDIENCE = "registry.actus-lang.org";
var MISSING_PERMISSION = "the workflow cannot request an OpenID Connect token; add `permissions: id-token: write` (and `contents: read`) to the job";
function maskSecret(secret, write = (text) => process.stdout.write(text)) {
  write(`::add-mask::${secret}
`);
}
async function requestWorkflowToken(env, fetchFunction, mask = (secret) => maskSecret(secret)) {
  const address = env["ACTIONS_ID_TOKEN_REQUEST_URL"];
  const requestToken = env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"];
  if (address === void 0 || address === "" || requestToken === void 0 || requestToken === "") {
    throw new Error(MISSING_PERMISSION);
  }
  mask(requestToken);
  const url = `${address}${address.includes("?") ? "&" : "?"}audience=${encodeURIComponent(REGISTRY_AUDIENCE)}`;
  const response = await fetchFunction(url, { headers: { authorization: `Bearer ${requestToken}`, accept: "application/json" } });
  if (!response.ok) throw new Error(`GitHub refused the OpenID Connect token request (status ${response.status}); ${MISSING_PERMISSION}`);
  const answer = await response.json().catch(() => void 0);
  const value = typeof answer === "object" && answer !== null ? answer["value"] : void 0;
  if (typeof value !== "string" || value === "") throw new Error("GitHub answered the OpenID Connect token request without a token");
  mask(value);
  return value;
}

// src/actions/publish/run.ts
import { mkdtemp, rm } from "node:fs/promises";
import { join as join2 } from "node:path";

// src/actions/publish/compiler-check.ts
var VERSION2 = /\d+\.\d+\.\d+[0-9A-Za-z.+-]*/;
async function registryCompiler(configUrl, fetcher) {
  try {
    const response = await fetcher(configUrl);
    if (!response.ok) return void 0;
    const config = await response.json();
    if (typeof config !== "object" || config === null) return void 0;
    const compiler = config["compiler"];
    return typeof compiler === "string" && compiler !== "" ? compiler : void 0;
  } catch {
    return void 0;
  }
}
async function checkCompilerVersion(options) {
  const compiler = await registryCompiler(options.configUrl, options.fetch);
  if (compiler === void 0) return;
  const output = await options.runner.run({
    file: options.actusBinary,
    args: ["--version"],
    cwd: options.workingDirectory,
    env: options.childEnvironment,
    label: "actus --version"
  });
  const firstLine = output.split("\n", 1)[0] ?? "";
  const version = VERSION2.exec(firstLine)?.[0] ?? firstLine.trim();
  if (version !== compiler) {
    throw new Error(`the registry builds with Actus ${compiler}; this workflow runs Actus ${version}; install Actus ${compiler} (config.json of ${options.configUrl} names it)`);
  }
}

// src/actions/publish/service-client.ts
var FINAL_STATES = ["published", "refused", "failed"];
function isFinalState(state) {
  return FINAL_STATES.includes(state);
}
function recordOf(value) {
  return typeof value === "object" && value !== null ? value : {};
}
async function readJson(response) {
  return recordOf(await response.json().catch(() => void 0));
}
function failure(action, response, body) {
  const error = recordOf(body["error"]);
  const code = typeof error["code"] === "string" ? `${error["code"]}: ` : "";
  const message = typeof error["message"] === "string" ? error["message"] : `status ${response.status}`;
  return new Error(`the registry service refused ${action} (status ${response.status}): ${code}${message}`);
}
async function sendPublication(connection, token, publication) {
  const response = await connection.fetch(`${connection.service}/v1/publications`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ index_line: publication.indexLine, provenance: publication.provenance })
  });
  const body = await readJson(response);
  if (!response.ok) throw failure("the publication", response, body);
  const id = body["id"];
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) throw new Error("the registry service accepted the publication without a number");
  return { id, url: typeof body["url"] === "string" ? body["url"] : "" };
}
async function readPublication(connection, id) {
  const response = await connection.fetch(`${connection.service}/v1/publications/${id}`, { headers: { accept: "application/json" } });
  const body = await readJson(response);
  if (!response.ok) throw failure("the status request", response, body);
  const state = body["state"];
  if (typeof state !== "string") throw new Error("the registry service answered without a state");
  const findings = Array.isArray(body["findings"]) ? body["findings"].map(recordOf) : [];
  return {
    state,
    url: typeof body["url"] === "string" ? body["url"] : "",
    findings: findings.map((entry) => ({
      code: typeof entry["code"] === "string" ? entry["code"] : "CHECK_FAILED",
      message: typeof entry["message"] === "string" ? entry["message"] : ""
    }))
  };
}

// src/actions/publish/read-publication-files.ts
import { readFile } from "node:fs/promises";
import { join } from "node:path";
async function readText(path) {
  const text = decodeUtf8(new Uint8Array(await readFile(path)));
  if (text === void 0) throw new Error(`${path} is not valid UTF-8`);
  return text;
}
async function readPublicationFiles(directory, owner, name) {
  const indexText = await readText(join(directory, "index", owner, name));
  const indexLine = indexText.split("\n").filter((line2) => line2.trim() !== "").at(-1);
  if (indexLine === void 0) throw new Error(`actus publish wrote an empty index file for ${owner}/${name}`);
  const line = parseIndexLine(indexLine);
  if (!line.ok) throw new Error(`actus publish wrote an index line that does not parse: ${line.message}`);
  const provenance = await readText(join(directory, "provenance", owner, name, `${line.value.version}.json`));
  return { indexLine, provenance, version: line.value.version };
}

// src/actions/publish/run.ts
var MAX_CONSECUTIVE_STATUS_FAILURES = 5;
function splitPackage(text) {
  const [owner = "", name = "", ...rest] = text.split("/");
  if (rest.length > 0 || !isOwnerName(owner) || !isPackageName(name)) throw new Error(`"${text}" is not a package in the form <owner>/<name>`);
  return { owner, name };
}
async function awaitOutcome(options, id) {
  const deadline = options.now() + options.timeoutMilliseconds;
  const connection = { service: options.service, fetch: options.fetch };
  let failures = 0;
  while (options.now() < deadline) {
    try {
      const outcome = await readPublication(connection, id);
      failures = 0;
      if (isFinalState(outcome.state)) return outcome;
    } catch (error) {
      failures += 1;
      if (failures >= MAX_CONSECUTIVE_STATUS_FAILURES) throw error;
    }
    await options.sleep(options.pollIntervalMilliseconds);
  }
  return void 0;
}
function link(url) {
  return url === "" ? "" : ` ${markdownText(url)}`;
}
function describe(subject, id, outcome, accepted, wait) {
  const outputs = { id: String(id), state: outcome?.state ?? "accepted", url: outcome?.url ?? accepted.url };
  if (outcome?.state === "published") {
    return { passed: true, summary: `## Published ${markdownText(subject)}

The archive is at${link(outcome.url)}
`, lines: [`published ${subject}: ${outcome.url}`], outputs };
  }
  if (outcome === void 0 && !wait) {
    const text = `accepted ${subject}; the pull request is${link(accepted.url)}`;
    return { passed: true, summary: `## Accepted ${markdownText(subject)}

The registry accepted the publication and did not wait for the outcome. Pull request:${link(accepted.url)}
`, lines: [text], outputs };
  }
  if (outcome === void 0) {
    const text = `${subject} is still not published when the time is up; the pull request is${link(accepted.url)}`;
    return { passed: false, summary: `## ${markdownText(subject)} is still being published

The time to wait is up. Pull request:${link(accepted.url)}
`, lines: [text], outputs };
  }
  const rows = outcome.findings.map((item) => `| \`${markdownText(item.code)}\` | ${markdownText(item.message)} |`);
  const table = rows.length === 0 ? "" : ["", "| Code | Finding |", "| --- | --- |", ...rows, ""].join("\n");
  const verdict = outcome.state === "refused" ? "refused" : "failed";
  const lines = [`${subject} ${verdict}:${link(outcome.url)}`, ...outcome.findings.map((item) => `${item.code}: ${item.message}`)];
  return { passed: false, summary: `## ${markdownText(subject)} ${verdict}

Pull request:${link(outcome.url)}
${table}`, lines, outputs };
}
async function runPublishAction(options) {
  const { owner, name } = splitPackage(options.package);
  const output = await mkdtemp(join2(options.temporaryRoot, "publish-"));
  try {
    await checkCompilerVersion({ ...options, configUrl: options.registryConfigUrl, actusBinary: options.actusBinary });
    await options.runner.run({
      file: options.actusBinary,
      args: ["publish", "--package", options.package, "--out", output],
      cwd: options.workingDirectory,
      env: options.childEnvironment,
      label: "actus publish"
    });
    const files = await readPublicationFiles(output, owner, name);
    const token = await options.requestToken();
    const accepted = await sendPublication({ service: options.service, fetch: options.fetch }, token, { indexLine: files.indexLine, provenance: files.provenance });
    const subject = `${options.package} ${files.version}`;
    const outcome = options.wait ? await awaitOutcome(options, accepted.id) : void 0;
    return describe(subject, accepted.id, outcome, accepted, options.wait);
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}

// src/actions/publish/environment.ts
var DEFAULT_SERVICE = "https://registry.actus-lang.org";
var REGISTRY_CONFIG_URL = "https://packages.actus-lang.org/config.json";
var POLL_INTERVAL_MILLISECONDS = 5e3;
var WAIT_MILLISECONDS = 20 * 60 * 1e3;
function serviceAddress(env) {
  const service = (readInput(env, "service") ?? DEFAULT_SERVICE).replace(/\/+$/, "");
  if (!service.startsWith("https://")) throw new Error(`the input "service" must be an https address, not ${service}`);
  return service;
}
function packageDirectory(env, workspace = process.cwd()) {
  const directory = readInput(env, "directory") ?? "";
  if (isAbsolute(directory) || directory.startsWith("/") || directory.split(/[\\/]/).includes("..")) {
    throw new Error(`the input "directory" must be a path below the workspace, not ${directory}`);
  }
  return resolve(workspace, directory);
}
function waitFlag(env) {
  const text = readInput(env, "wait") ?? "true";
  if (text !== "true" && text !== "false") throw new Error(`the input "wait" must be true or false, not ${text}`);
  return text === "true";
}
async function publishFromEnvironment(env) {
  const actus = readInput(env, "actus") ?? "actus";
  const workingDirectory = packageDirectory(env);
  return runPublishAction({
    package: requireInput(env, "package"),
    service: serviceAddress(env),
    actusBinary: actus.includes("/") ? resolve(actus) : actus,
    workingDirectory,
    temporaryRoot: env["RUNNER_TEMP"] ?? tmpdir(),
    registryConfigUrl: REGISTRY_CONFIG_URL,
    childEnvironment: childEnvironment(rebuildEnvironment(env)),
    wait: waitFlag(env),
    runner: new ExecProcessRunner(),
    fetch,
    requestToken: () => requestWorkflowToken(env, fetch),
    sleep: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
    now: () => Date.now(),
    pollIntervalMilliseconds: POLL_INTERVAL_MILLISECONDS,
    timeoutMilliseconds: WAIT_MILLISECONDS
  });
}

// src/actions/publish/main.ts
process.exitCode = await runAction(process.env, publishFromEnvironment);
