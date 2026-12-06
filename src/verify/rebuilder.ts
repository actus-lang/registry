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
  /**
   * The archive the build wrote, as a path of the local file system. The upload job writes it to
   * the stores after checking its `sha256` against the index line. It exists as long as the
   * rebuilder's work directory does.
   */
  readonly archivePath: string;
}

/**
 * Builds a version again from public source with the registry compiler (ADR-0142 [O11]).
 * It throws when the checkout or the publication fails. The real implementation is
 * `ProcessRebuilder` (`src/rebuild/`), which runs `git` and `actus`; tests use `FakeRebuilder`.
 */
export interface Rebuilder {
  rebuild(request: RebuildRequest): Promise<RebuildResult>;
}
