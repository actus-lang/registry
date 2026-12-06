import { decodeUtf8 } from "../bytes/index.js";
import { type Parsed, parsed, refused } from "../finding/index.js";
import { isNumericId } from "../index/index.js";

/** The record `sources/<owner>/<name>` (ADR-0142 [O8]): the repository a package is built from. */
export interface SourceRecord {
  readonly provider: "github";
  /** The numeric repository id, which survives a rename. */
  readonly repositoryId: number;
}

/** The one accepted byte form: `{"provider":"github","repository_id":<n>}` and a newline. */
export function formatSourceRecord(record: SourceRecord): string {
  return `${JSON.stringify({ provider: record.provider, repository_id: record.repositoryId })}\n`;
}

/** Parses `sources/<owner>/<name>` and refuses any byte form other than `formatSourceRecord`. */
export function parseSourceRecord(bytes: Uint8Array): Parsed<SourceRecord> {
  const text = decodeUtf8(bytes);
  if (text === undefined) return refused("not valid UTF-8");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return refused("not valid JSON");
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return refused("must be a JSON object");
  const fields = json as Record<string, unknown>;
  const repositoryId = fields["repository_id"];
  if (fields["provider"] !== "github") return refused('"provider" must be "github"');
  if (!isNumericId(repositoryId)) return refused('"repository_id" must be a positive integer');
  const record: SourceRecord = { provider: "github", repositoryId };
  if (text !== formatSourceRecord(record)) {
    return refused(`must be written exactly as ${formatSourceRecord(record).trimEnd()} and a newline`);
  }
  return parsed(record);
}
