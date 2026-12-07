import { encodeUtf8 } from "../../bytes/index.js";
import {
  AutoMergeNotEnabledError,
  type CheckRunInfo,
  type CreatedPullRequest,
  type GitHubAppClient,
  type NewPullRequest,
  type PullRequestInfo,
  type WorkflowRunInfo,
} from "./client.js";

/** A `GitHubAppClient` for tests: files and pull requests are kept in memory and every write is recorded. */
export class FakeGitHubAppClient implements GitHubAppClient {
  /** The files on `main`, by path. */
  readonly files = new Map<string, string>();
  readonly openBranches = new Set<string>();
  readonly created: NewPullRequest[] = [];
  readonly pullRequests = new Map<number, PullRequestInfo>();
  readonly checkRuns = new Map<string, CheckRunInfo>();
  readonly workflowRuns = new Map<string, WorkflowRunInfo>();
  /** When true, `createPullRequest` opens the pull request and then fails to turn on auto-merge. */
  autoMergeFails = false;
  nextNumber = 7;

  readFile(path: string): Promise<Uint8Array | undefined> {
    const text = this.files.get(path);
    return Promise.resolve(text === undefined ? undefined : encodeUtf8(text));
  }

  hasOpenPullRequest(branch: string): Promise<boolean> {
    return Promise.resolve(this.openBranches.has(branch));
  }

  createPullRequest(request: NewPullRequest): Promise<CreatedPullRequest> {
    this.created.push(request);
    const created = { number: this.nextNumber, url: `https://github.com/actus-lang/registry-index/pull/${this.nextNumber}` };
    this.nextNumber += 1;
    if (this.autoMergeFails) return Promise.reject(new AutoMergeNotEnabledError(created, "merge queue is not enabled"));
    return Promise.resolve(created);
  }

  getPullRequest(number: number): Promise<PullRequestInfo | undefined> {
    return Promise.resolve(this.pullRequests.get(number));
  }

  getCheckRun(commit: string, name: string): Promise<CheckRunInfo | undefined> {
    return Promise.resolve(this.checkRuns.get(`${commit}/${name}`));
  }

  getWorkflowRun(commit: string, name: string): Promise<WorkflowRunInfo | undefined> {
    return Promise.resolve(this.workflowRuns.get(`${commit}/${name}`));
  }
}
