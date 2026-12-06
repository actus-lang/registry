import { type HttpGitHubOptions, githubHeaders } from "./http.js";

const API = "https://api.github.com";
const EXCERPT_LENGTH = 300;

/**
 * The numeric GitHub id of the author of a pull request, from `GET /repos/{repository}/pulls/{number}`
 * (`user.id`). The merge queue has no pull request in its event, only the number in the name of its
 * branch, so the author is asked of the API (ADR-0142 [O6]). It throws when the pull request does
 * not exist or the answer has no author id; it never guesses.
 */
export async function findPullRequestAuthorId(options: HttpGitHubOptions, repository: string, number: number): Promise<number> {
  const path = `/repos/${repository}/pulls/${number}`;
  const response = await options.fetch(`${API}${path}`, { headers: githubHeaders(options.token), redirect: "follow" });
  const text = await response.text();
  if (!response.ok) throw new Error(`GitHub ${path}: status ${response.status}: ${text.slice(0, EXCERPT_LENGTH)}`);
  const body: unknown = JSON.parse(text);
  const fields = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const user = fields["user"];
  const id = typeof user === "object" && user !== null ? (user as Record<string, unknown>)["id"] : undefined;
  if (fields["number"] !== number || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`GitHub ${path}: unexpected answer`);
  }
  return id;
}
