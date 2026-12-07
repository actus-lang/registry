/** A file of a publication: a path in the index repository and its exact text. */
export interface PublicationFile {
  readonly path: string;
  readonly content: string;
}

export interface NewPullRequest {
  /** `publish/<owner>-<name>-<version>` */
  readonly branch: string;
  readonly title: string;
  readonly body: string;
  readonly files: readonly PublicationFile[];
}

export interface CreatedPullRequest {
  readonly number: number;
  readonly url: string;
}

export interface PullRequestInfo {
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly state: "open" | "closed";
  readonly merged: boolean;
  /** The commit the merge made on `main`, once merged. */
  readonly mergeCommit?: string;
  readonly headRef: string;
  readonly headSha: string;
}

export interface CheckRunInfo {
  readonly status: "queued" | "in_progress" | "completed";
  /** Present when the status is `completed`: `success`, `failure`, ... */
  readonly conclusion?: string;
  /** The message of each failure annotation of the run. */
  readonly annotations: readonly string[];
}

export interface WorkflowRunInfo {
  readonly status: "queued" | "in_progress" | "completed";
  readonly conclusion?: string;
}

/** What the service reads of the index repository's current state ([P8]). */
export interface IndexRepositoryReader {
  /** The bytes of a file on `main`, or `undefined` when there is none. */
  readFile(path: string): Promise<Uint8Array | undefined>;
  hasOpenPullRequest(branch: string): Promise<boolean>;
}

/** What the service writes: a pull request that merges itself through the merge queue ([P10], [P11]). */
export interface PublicationWriter {
  /** Creates the branch from `main` with one commit of the files, opens the pull request and turns on auto-merge. */
  createPullRequest(request: NewPullRequest): Promise<CreatedPullRequest>;
}

/** What the status endpoint reads about a pull request ([P4]). */
export interface PublicationStatusReader {
  getPullRequest(number: number): Promise<PullRequestInfo | undefined>;
  getCheckRun(commit: string, name: string): Promise<CheckRunInfo | undefined>;
  getWorkflowRun(commit: string, name: string): Promise<WorkflowRunInfo | undefined>;
}

/** The registry GitHub App's view of the index repository. Tests use `FakeGitHubAppClient`. */
export type GitHubAppClient = IndexRepositoryReader & PublicationWriter & PublicationStatusReader;

/**
 * The pull request was opened but auto-merge could not be turned on. The pull request stays open
 * for a maintainer to merge or close ([P14]).
 */
export class AutoMergeNotEnabledError extends Error {
  constructor(
    readonly pullRequest: CreatedPullRequest,
    detail: string,
  ) {
    super(`auto-merge was not enabled on pull request ${pullRequest.number}: ${detail}`);
    this.name = "AutoMergeNotEnabledError";
  }
}
