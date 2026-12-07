import { type HttpGitHubOptions, githubHeaders } from "./http.js";

const API = "https://api.github.com";
const EXCERPT_LENGTH = 300;

/** The author of a pull request and the text of its body. */
export interface PullRequestDetails {
  readonly authorId: number;
  readonly login: string;
  /** `Bot` for an App, `User` for a person. */
  readonly type: string;
  readonly body: string;
}

function fieldsOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/**
 * The author (id, login, type) and the body of a pull request, from `GET /repos/{repository}/pulls/{number}`.
 * The merge queue has no pull request in its event, only the number in the name of its branch, so
 * the author is asked of the API (ADR-0142 [O6], ADR-0143 [P12]). It throws when the pull request
 * does not exist or the answer has no author; it never guesses.
 */
export async function findPullRequestDetails(options: HttpGitHubOptions, repository: string, number: number): Promise<PullRequestDetails> {
  const path = `/repos/${repository}/pulls/${number}`;
  const response = await options.fetch(`${API}${path}`, { headers: githubHeaders(options.token), redirect: "follow" });
  const answer = await response.text();
  if (!response.ok) throw new Error(`GitHub ${path}: status ${response.status}: ${answer.slice(0, EXCERPT_LENGTH)}`);
  const fields = fieldsOf(JSON.parse(answer));
  const user = fieldsOf(fields["user"]);
  const { id, login, type, body } = { id: user["id"], login: user["login"], type: user["type"], body: fields["body"] };
  if (fields["number"] !== number || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`GitHub ${path}: unexpected answer`);
  }
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return { authorId: id, login: text(login), type: text(type), body: text(body) };
}

/**
 * The numeric GitHub id of the author of a pull request (ADR-0142 [O6]). It throws when the pull
 * request does not exist or the answer has no author id; it never guesses.
 */
export async function findPullRequestAuthorId(options: HttpGitHubOptions, repository: string, number: number): Promise<number> {
  return (await findPullRequestDetails(options, repository, number)).authorId;
}
