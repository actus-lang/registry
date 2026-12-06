export interface GitHubAccountInfo {
  readonly id: number;
  readonly kind: "user" | "organization";
}

export interface GitHubRepositoryInfo {
  /** The numeric id of the repository; it survives a rename. */
  readonly id: number;
  /** The numeric id of the account that owns the repository. */
  readonly ownerId: number;
}

/**
 * What the registry asks GitHub (ADR-0142 [O6] to [O9]). Every lookup returns
 * `undefined` for something that does not exist. A real implementation reads
 * the GitHub API; tests use `MemoryGitHubDirectory`.
 */
export interface GitHubDirectory {
  /** The account that has this name now. */
  findAccount(name: string): Promise<GitHubAccountInfo | undefined>;
  findRepository(owner: string, name: string): Promise<GitHubRepositoryInfo | undefined>;
  /** The commit a tag names, with an annotated tag followed to its commit. */
  resolveTag(owner: string, repository: string, tag: string): Promise<string | undefined>;
}
