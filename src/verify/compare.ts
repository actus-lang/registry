import { type Finding, finding } from "../finding/index.js";

function readObject(text: string): Record<string, unknown> | undefined {
  try {
    const json: unknown = JSON.parse(text);
    const isObject = typeof json === "object" && json !== null && !Array.isArray(json);
    return isObject ? (json as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function show(value: unknown): string {
  return value === undefined ? "(absent)" : JSON.stringify(value);
}

export interface JsonComparison {
  /** What the field names are called in a finding, for example `provenance.` before `commit`. */
  readonly fieldPrefix: string;
  readonly path: string;
  /** What the registry's build produced. */
  readonly expected: string;
  /** What the pull request holds. */
  readonly actual: string;
}

/**
 * The verdict is byte equality. To tell the author what differs, the two JSON objects
 * are compared field by field in alphabetical order; when no field differs (spacing or
 * key order), the whole text is named.
 */
export function compareRebuilt(comparison: JsonComparison): Finding[] {
  const { fieldPrefix, path, expected, actual } = comparison;
  if (expected === actual) return [];
  const expectedFields = readObject(expected);
  const actualFields = readObject(actual);
  const names = Object.keys({ ...expectedFields, ...actualFields }).sort();
  const differing = names.filter((name) => show(expectedFields?.[name]) !== show(actualFields?.[name]));
  if (expectedFields === undefined || actualFields === undefined || differing.length === 0) {
    const message = `${path} differs from what the registry built; expected ${expected}`;
    return [finding("REBUILD_MISMATCH", message, { path, field: `${fieldPrefix}(whole text)`, expected, actual })];
  }
  return differing.map((name) => {
    const message = `${path}: field ${fieldPrefix}${name} is ${show(actualFields[name])}; the registry built ${show(expectedFields[name])}`;
    return finding("REBUILD_MISMATCH", message, {
      path,
      field: `${fieldPrefix}${name}`,
      expected: show(expectedFields[name]),
      actual: show(actualFields[name]),
    });
  });
}
