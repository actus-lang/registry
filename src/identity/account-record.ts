import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { isNumericId } from "../index/index.js";

/**
 * The record `accounts/<owner>` (ADR-0142 [O6], [O7]). `publishers` is allowed for an
 * organization only: the ids of the accounts that may publish for it.
 */
export interface AccountRecord {
  readonly provider: "github";
  readonly id: number;
  readonly kind: "user" | "organization";
  readonly publishers?: readonly number[];
}

/**
 * The one accepted byte form of the record: one compact JSON object, keys in
 * alphabetical order (`id`, `kind`, `provider`, `publishers`), and a newline at the end.
 */
export function formatAccountRecord(record: AccountRecord): string {
  const ordered: Record<string, unknown> = { id: record.id, kind: record.kind, provider: record.provider };
  if (record.publishers !== undefined) ordered["publishers"] = record.publishers;
  return `${JSON.stringify(ordered)}\n`;
}

function readPublishers(value: unknown): Parsed<number[] | undefined> {
  if (value === undefined) return parsed(undefined);
  const isIdList = Array.isArray(value) && (value as unknown[]).every(isNumericId);
  if (!isIdList) return refused('"publishers" must be a list of account ids');
  const ids = value as number[];
  if (new Set(ids).size !== ids.length) return refused('"publishers" lists an id twice');
  return parsed(ids);
}

function readRecord(json: unknown): Parsed<AccountRecord> {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json as Record<string, unknown>;
  const unknownKey = Object.keys(fields).find((key) => !["provider", "id", "kind", "publishers"].includes(key));
  if (unknownKey !== undefined) return refused(`unknown field "${unknownKey}"`);
  if (fields["provider"] !== "github") return refused('"provider" must be "github"');
  const id = fields["id"];
  if (!isNumericId(id)) return refused('"id" must be a positive integer');
  const kind = fields["kind"];
  if (kind !== "user" && kind !== "organization") return refused('"kind" must be "user" or "organization"');
  const publishers = readPublishers(fields["publishers"]);
  if (!publishers.ok) return publishers;
  if (publishers.value !== undefined && kind !== "organization") {
    return refused('"publishers" is allowed for an organization only');
  }
  const base = { provider: "github", id, kind } as const;
  return parsed(publishers.value === undefined ? base : { ...base, publishers: publishers.value });
}

/** Parses `accounts/<owner>` and refuses any byte form other than `formatAccountRecord`. */
export function parseAccountRecord(bytes: Uint8Array): Parsed<AccountRecord> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("not valid UTF-8");
  let json: unknown;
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
