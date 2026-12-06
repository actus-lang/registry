import { type Parsed, parsed, refused } from "../finding/index.js";
import { isChecksum, isOwnerName, isPackageName, isVersion } from "./syntax.js";

const RUNTIMES = ["core", "freestanding", "std"];

export interface IndexDependency {
  readonly name: string;
  readonly package: string;
  readonly requirement: string;
  readonly registry?: string;
}

/** One line of an index file (REQ-PKG-0014). `raw` is the line text exactly as written. */
export interface IndexLine {
  readonly raw: string;
  readonly name: string;
  readonly owner: string;
  readonly packageName: string;
  readonly version: string;
  readonly sha256: string;
  readonly compiler: string;
  readonly runtime: string;
  readonly dependencies: readonly IndexDependency[];
  readonly effects: readonly string[];
  readonly interfaceHash?: string;
  readonly yanked: boolean;
  /** Every field of the JSON object, known or not (REQ-PKG-0015). */
  readonly fields: Readonly<Record<string, unknown>>;
}

type Fields = Record<string, unknown>;

function isPlainObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredText(fields: Fields, key: string): Parsed<string> {
  const value = fields[key];
  if (value === undefined) return refused(`missing field "${key}"`);
  if (typeof value !== "string") return refused(`field "${key}" must be a string`);
  return parsed(value);
}

function parseDependency(entry: unknown, position: number): Parsed<IndexDependency> {
  const where = `dependencies[${position}]`;
  if (!isPlainObject(entry)) return refused(`${where} must be an object`);
  for (const key of ["name", "package", "requirement"]) {
    if (typeof entry[key] !== "string") return refused(`${where}.${key} must be a string`);
  }
  const registry = entry["registry"];
  if (registry !== undefined && typeof registry !== "string") {
    return refused(`${where}.registry must be a string`);
  }
  return parsed({
    name: entry["name"] as string,
    package: entry["package"] as string,
    requirement: entry["requirement"] as string,
    ...(registry === undefined ? {} : { registry }),
  });
}

function parseDependencies(value: unknown): Parsed<IndexDependency[]> {
  if (value === undefined) return parsed([]);
  if (!Array.isArray(value)) return refused('field "dependencies" must be a list');
  const items: IndexDependency[] = [];
  for (const [position, entry] of (value as unknown[]).entries()) {
    const dependency = parseDependency(entry, position);
    if (!dependency.ok) return dependency;
    items.push(dependency.value);
  }
  return parsed(items);
}

function parseEffects(value: unknown): Parsed<string[]> {
  if (value === undefined) return parsed([]);
  const isTextList = Array.isArray(value) && (value as unknown[]).every((entry) => typeof entry === "string");
  return isTextList ? parsed(value as string[]) : refused('field "effects" must be a list of names');
}

function parseOptionalChecksum(fields: Fields, key: string): Parsed<string | undefined> {
  const value = fields[key];
  if (value === undefined) return parsed(undefined);
  if (typeof value !== "string" || !isChecksum(value)) {
    return refused(`field "${key}" must be sha256: and 64 lower case hex digits`);
  }
  return parsed(value);
}

function parseFullName(name: string): Parsed<{ owner: string; packageName: string }> {
  const [owner, packageName, ...rest] = name.split("/");
  const valid =
    rest.length === 0 &&
    owner !== undefined &&
    packageName !== undefined &&
    isOwnerName(owner) &&
    isPackageName(packageName);
  return valid ? parsed({ owner, packageName }) : refused(`"${name}" is not a package name <owner>/<name>`);
}

/** Parses the required scalar fields. */
function parseScalars(fields: Fields) {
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
    runtime: runtime.value,
  });
}

/** Parses the optional fields: `dependencies`, `effects`, `interface` and `yanked`. */
function parseOptionals(fields: Fields) {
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
    ...(interfaceHash.value === undefined ? {} : { interfaceHash: interfaceHash.value }),
    yanked,
  });
}

/** REQ-PKG-0014: required fields, checksum and version forms, optional fields. */
export function parseIndexLine(raw: string): Parsed<IndexLine> {
  let json: unknown;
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
