import type {
  CheckRunInfo,
  CreatedPullRequest,
  GitHubAppClient,
  NewPullRequest,
  PullRequestInfo,
  WorkflowRunInfo,
} from "./client.js";
import { createPublicationPullRequest } from "./create-pull-request.js";
import { GitHubApi } from "./github-api.js";
import type { InstallationTokenProvider } from "./installation-token.js";
import {
  hasOpenPullRequest,
  readCheckRun,
  readIndexFile,
  readPullRequest,
  readWorkflowRun,
} from "./read-index-repository.js";

/** A `GitHubAppClient` that calls the GitHub REST and GraphQL APIs as the registry App ([P10], [P11]). */
export class HttpGitHubAppClient implements GitHubAppClient {
  private readonly api: GitHubApi;

  constructor(
    private readonly repository: string,
    fetchImpl: typeof fetch,
    tokens: InstallationTokenProvider,
  ) {
    this.api = new GitHubApi(fetchImpl, () => tokens.token());
  }

  readFile(path: string): Promise<Uint8Array | undefined> {
    return readIndexFile(this.api, this.repository, path);
  }

  hasOpenPullRequest(branch: string): Promise<boolean> {
    return hasOpenPullRequest(this.api, this.repository, branch);
  }

  createPullRequest(request: NewPullRequest): Promise<CreatedPullRequest> {
    return createPublicationPullRequest(this.api, this.repository, request);
  }

  getPullRequest(number: number): Promise<PullRequestInfo | undefined> {
    return readPullRequest(this.api, this.repository, number);
  }

  getCheckRun(commit: string, name: string): Promise<CheckRunInfo | undefined> {
    return readCheckRun(this.api, this.repository, commit, name);
  }

  getWorkflowRun(commit: string, name: string): Promise<WorkflowRunInfo | undefined> {
    return readWorkflowRun(this.api, this.repository, commit, name);
  }
}
