import { type Finding, finding } from "../finding/index.js";
import { type Provenance, expectedTag, parseProvenance } from "../source/index.js";

export interface ProvenanceCheck {
  readonly findings: readonly Finding[];
  readonly provenance?: Provenance;
}

export interface ProvenanceFileInput {
  readonly path: string;
  readonly version: string;
  readonly base: Uint8Array | undefined;
  readonly head: Uint8Array | undefined;
}

/**
 * REQ-PKG-0077, ADR-0142 [O9]: the provenance file of the new version is added, is in the
 * exact form, and its tag is `v<version>` or `<directory>/v<version>`.
 */
export function checkProvenanceFile(input: ProvenanceFileInput): ProvenanceCheck {
  const { path, version, base, head } = input;
  if (base !== undefined) {
    return { findings: [finding("PROVENANCE_EXISTS", `${path} already exists; a published version keeps its provenance`, { path })] };
  }
  if (head === undefined) {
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
