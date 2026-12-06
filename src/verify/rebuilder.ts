export interface RebuildRequest {
  /** The repository URL of the provenance record. */
  readonly repository: string;
  readonly commit: string;
  /** The directory of the package inside the repository; empty at the root. */
  readonly directory: string;
  /** The full package name `<owner>/<name>`. */
  readonly package: string;
  readonly version: string;
}

/** What `actus publish --package` writes for a version. */
export interface RebuildResult {
  /** The index line, without its newline. */
  readonly indexLine: string;
  /** The text of the provenance file, with its newline. */
  readonly provenance: string;
}

/**
 * Builds a version again from public source with the registry compiler (ADR-0142 [O11]).
 * It throws when the checkout or the publication fails. The real implementation runs
 * `git` and `actus`; phase A has only the interface and `FakeRebuilder`.
 */
export interface Rebuilder {
  rebuild(request: RebuildRequest): Promise<RebuildResult>;
}
