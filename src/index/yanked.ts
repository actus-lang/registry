type Fields = Record<string, unknown>;

function readFields(raw: string): Fields | undefined {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return typeof json === "object" && json !== null && !Array.isArray(json) ? (json as Fields) : undefined;
}

const TRAILING_YANKED = /"yanked":(?:true|false)\}$/;

/**
 * ADR-0145 [Y2]: the index line with its `yanked` value set and every other byte kept. The
 * compiler writes `yanked` last (keys are in alphabetical order, compact JSON), so the usual
 * change replaces the last two tokens of the line; a line that has no `yanked` gets it appended;
 * any other form is written again with its keys in their order.
 */
export function setYanked(raw: string, yanked: boolean): string {
  const value = yanked ? "true" : "false";
  if (TRAILING_YANKED.test(raw)) return raw.replace(TRAILING_YANKED, `"yanked":${value}}`);
  const fields = readFields(raw);
  if (fields === undefined) throw new Error("the index line is not a JSON object");
  if (fields["yanked"] === undefined && raw.endsWith("}") && !raw.endsWith("{}")) return `${raw.slice(0, -1)},"yanked":${value}}`;
  return JSON.stringify({ ...fields, yanked });
}

/** Whether the line says `yanked: true`; a missing key means not yanked. */
function isYanked(fields: Fields): boolean {
  return fields["yanked"] === true;
}

function withoutYanked(fields: Fields): string {
  return JSON.stringify(Object.entries(fields).filter(([key]) => key !== "yanked"));
}

/**
 * ADR-0145 [Y3]: two index lines that are equal in every key, in the same order, except for the
 * value of `yanked`, which differs (a missing key counts as `false`).
 */
export function differsOnlyInYanked(before: string, after: string): boolean {
  const left = readFields(before);
  const right = readFields(after);
  if (left === undefined || right === undefined) return false;
  return withoutYanked(left) === withoutYanked(right) && isYanked(left) !== isYanked(right);
}

/** Whether two index lines differ in the effective value of `yanked`, whatever else differs. */
export function changesYanked(before: string, after: string): boolean {
  const left = readFields(before);
  const right = readFields(after);
  return left !== undefined && right !== undefined && isYanked(left) !== isYanked(right);
}
