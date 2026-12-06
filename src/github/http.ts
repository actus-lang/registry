import type { GitHubAccountInfo, GitHubDirectory, GitHubRepositoryInfo } from "./directory.js";

const API = "https://api.github.com";
const MAX_TAG_LEVELS = 5;
const EXCERPT_LENGTH = 300;

export interface HttpGitHubOptions {
  readonly fetch: typeof fetch;
  /** A token for the API, or none for anonymous (rate limited) calls. */
  readonly token?: string;
}

interface Json {
  readonly [key: string]: unknown;
}

function asObject(value: unknown): Json {
  return typeof value === "object" && value !== null ? (value as Json) : {};
}

/** A `GitHubDirectory` that reads the GitHub REST API (ADR-0142 [O6] to [O9]). */
export class HttpGitHubDirectory implements GitHubDirectory {
  constructor(private readonly options: HttpGitHubOptions) {}

  async findAccount(name: string): Promise<GitHubAccountInfo | undefined> {
    const body = await this.getJson(`/users/${encodeURIComponent(name)}`);
    if (body === undefined) return undefined;
    const kind = body["type"] === "Organization" ? "organization" : body["type"] === "User" ? "user" : undefined;
    if (typeof body["id"] !== "number" || kind === undefined) throw new Error(`GitHub account ${name}: unexpected answer`);
    return { id: body["id"], kind };
  }

  /**
   * GitHub answers a renamed repository with a redirect; `fetch` follows it, so the answer is the
   * repository the name leads to now. The caller compares numeric ids, which survive a rename.
   */
  async findRepository(owner: string, name: string): Promise<GitHubRepositoryInfo | undefined> {
    const body = await this.getJson(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
    if (body === undefined) return undefined;
    const ownerId = asObject(body["owner"])["id"];
    if (typeof body["id"] !== "number" || typeof ownerId !== "number") {
      throw new Error(`GitHub repository ${owner}/${name}: unexpected answer`);
    }
    return { id: body["id"], ownerId };
  }

  async resolveTag(owner: string, repository: string, tag: string): Promise<string | undefined> {
    const repo = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
    const ref = await this.getJson(`${repo}/git/ref/tags/${encodeTagPath(tag)}`);
    if (ref === undefined) return undefined;
    let target = asObject(ref["object"]);
    for (let level = 0; level < MAX_TAG_LEVELS; level += 1) {
      const sha = target["sha"];
      if (typeof sha !== "string") throw new Error(`GitHub tag ${tag}: unexpected answer`);
      if (target["type"] === "commit") return sha;
      if (target["type"] !== "tag") throw new Error(`GitHub tag ${tag} names a ${String(target["type"])}, not a commit`);
      const annotated = await this.getJson(`${repo}/git/tags/${sha}`);
      if (annotated === undefined) return undefined;
      target = asObject(annotated["object"]);
    }
    throw new Error(`GitHub tag ${tag} is nested more than ${MAX_TAG_LEVELS} levels deep`);
  }

  private async getJson(path: string): Promise<Json | undefined> {
    const response = await this.options.fetch(`${API}${path}`, { headers: this.headers(), redirect: "follow" });
    if (response.status === 404) return undefined;
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`GitHub ${path}: status ${response.status}: ${text.slice(0, EXCERPT_LENGTH)}`);
    }
    return asObject(JSON.parse(text));
  }

  private headers(): Record<string, string> {
    return githubHeaders(this.options.token);
  }
}

/** The headers of every call to the GitHub REST API; the token is optional. */
export function githubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "actus-registry",
  };
  if (token !== undefined) headers["Authorization"] = `Bearer ${token}`;
  return headers;
}

/** A tag may contain `/`, which stays a separator; every other character is encoded. */
function encodeTagPath(tag: string): string {
  return tag.split("/").map(encodeURIComponent).join("/");
}
