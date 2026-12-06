import type { GitHubAccountInfo, GitHubDirectory, GitHubRepositoryInfo } from "./directory.js";

/** An in-memory `GitHubDirectory` for tests. Names are compared in lower case, as GitHub does. */
export class MemoryGitHubDirectory implements GitHubDirectory {
  private readonly accounts = new Map<string, GitHubAccountInfo>();
  private readonly repositories = new Map<string, GitHubRepositoryInfo>();
  private readonly tags = new Map<string, string>();

  addAccount(name: string, info: GitHubAccountInfo): this {
    this.accounts.set(name.toLowerCase(), info);
    return this;
  }

  addRepository(owner: string, name: string, info: GitHubRepositoryInfo): this {
    this.repositories.set(`${owner}/${name}`.toLowerCase(), info);
    return this;
  }

  /** Records the commit a tag names. An annotated tag is stored already followed to its commit. */
  addTag(owner: string, repository: string, tag: string, commit: string): this {
    this.tags.set(`${owner}/${repository}@${tag}`.toLowerCase(), commit);
    return this;
  }

  findAccount(name: string): Promise<GitHubAccountInfo | undefined> {
    return Promise.resolve(this.accounts.get(name.toLowerCase()));
  }

  findRepository(owner: string, name: string): Promise<GitHubRepositoryInfo | undefined> {
    return Promise.resolve(this.repositories.get(`${owner}/${name}`.toLowerCase()));
  }

  resolveTag(owner: string, repository: string, tag: string): Promise<string | undefined> {
    return Promise.resolve(this.tags.get(`${owner}/${repository}@${tag}`.toLowerCase()));
  }
}
