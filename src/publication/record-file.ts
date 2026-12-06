import { bytesEqual } from "../bytes/index.js";
import { type Finding, type FindingCode, type Parsed, finding } from "../finding/index.js";

export interface RecordFileInput<Record> {
  readonly path: string;
  /** The file in the base tree, when there is one. */
  readonly base: Uint8Array | undefined;
  readonly head: Uint8Array | undefined;
  readonly parse: (bytes: Uint8Array) => Parsed<Record>;
  readonly codes: { readonly missing: FindingCode; readonly changed: FindingCode; readonly invalid: FindingCode };
}

export interface RecordFile<Record> {
  readonly findings: readonly Finding[];
  /** The record that applies to the publication: the existing one, or the one the pull request adds. */
  readonly record?: Record;
  /** True when the pull request adds the record. */
  readonly isNew: boolean;
}

function existingRecord<Record>(input: RecordFileInput<Record>, base: Uint8Array): RecordFile<Record> {
  const { path, head, parse, codes } = input;
  const record = parse(base);
  if (!record.ok) {
    return { findings: [finding(codes.invalid, `${path}: the existing record is invalid: ${record.message}`, { path })], isNew: false };
  }
  // A deleted record is reported as a deleted path; here only a change is a finding.
  if (head !== undefined && !bytesEqual(base, head)) {
    return { findings: [finding(codes.changed, `${path} already exists and must not change`, { path })], isNew: false };
  }
  return { findings: [], record: record.value, isNew: false };
}

function addedRecord<Record>(input: RecordFileInput<Record>, head: Uint8Array | undefined): RecordFile<Record> {
  const { path, parse, codes } = input;
  if (head === undefined) {
    return { findings: [finding(codes.missing, `${path} does not exist; the first publication adds it`, { path })], isNew: true };
  }
  const record = parse(head);
  if (!record.ok) {
    return { findings: [finding(codes.invalid, `${path}: ${record.message}`, { path })], isNew: true };
  }
  return { findings: [], record: record.value, isNew: true };
}

/**
 * ADR-0142 [O6], [O8]: a record file that exists in the base tree stays byte for byte
 * the same; one that does not is added by the first publication in its exact form.
 */
export function checkRecordFile<Record>(input: RecordFileInput<Record>): RecordFile<Record> {
  return input.base === undefined ? addedRecord(input, input.head) : existingRecord(input, input.base);
}
