import { encodeUtf8 } from "../../bytes/index.js";
import { type IndexLine, parseIndexLine } from "../../index/index.js";
import { type Provenance, expectedTag, parseProvenance } from "../../source/index.js";
import { requiredString } from "../request-body.js";
import { ServiceError } from "../service-error.js";

/** The publication in a `POST /v1/publications` body, parsed and checked for form ([P8]). */
export interface PublicationRequest {
  readonly line: IndexLine;
  /** The index line as it is appended: one line, without its newline. */
  readonly lineText: string;
  readonly provenance: Provenance;
  /** The provenance record exactly as received, in its one accepted byte form. */
  readonly provenanceText: string;
}

function readIndexLine(text: string): { line: IndexLine; lineText: string } {
  const lineText = text.endsWith("\n") ? text.slice(0, -1) : text;
  if (lineText.includes("\n") || lineText.trim() === "") {
    throw new ServiceError(400, "INDEX_LINE_INVALID", '"index_line" must be exactly one line');
  }
  const parsedLine = parseIndexLine(lineText);
  if (!parsedLine.ok) throw new ServiceError(422, "INDEX_LINE_INVALID", `"index_line" ${parsedLine.message}`);
  return { line: parsedLine.value, lineText };
}

/**
 * [P8]: the index line and the provenance record are well formed, and the tag of the provenance
 * is the tag of the version (REQ-PKG-0077). The package and the version come from the line.
 */
export function parsePublicationRequest(body: Readonly<Record<string, unknown>>): PublicationRequest {
  const { line, lineText } = readIndexLine(requiredString(body, "index_line"));
  const provenanceText = requiredString(body, "provenance");
  const provenance = parseProvenance(encodeUtf8(provenanceText));
  if (!provenance.ok) throw new ServiceError(422, "PROVENANCE_INVALID", `"provenance" ${provenance.message}`);
  const tag = expectedTag(provenance.value.directory, line.version);
  if (provenance.value.tag !== tag) {
    const message = `the tag of ${line.version} in directory "${provenance.value.directory}" is ${tag}, not ${provenance.value.tag}`;
    throw new ServiceError(422, "PROVENANCE_TAG", message);
  }
  return { line, lineText, provenance: provenance.value, provenanceText };
}
