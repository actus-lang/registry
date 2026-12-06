import { findPullRequestAuthorId } from "../../github/index.js";
import { type ActionEnvironment, readPullRequestAuthorId, readQueuedPullRequestNumber } from "../runtime/index.js";

/**
 * The numeric id of the author of the pull request this run checks (ADR-0142 [O6]). On
 * `pull_request` it is in the event. On `merge_group` the event has only the queue branch, whose
 * name holds the number of the pull request; the author is read from the GitHub API.
 */
export async function resolveAuthorId(env: ActionEnvironment, fetchFunction: typeof fetch, token: string | undefined): Promise<number> {
  if (env["GITHUB_EVENT_NAME"] !== "merge_group") return readPullRequestAuthorId(env);
  const repository = env["GITHUB_REPOSITORY"];
  if (repository === undefined || !/^[A-Za-z0-9-]+\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("GITHUB_REPOSITORY is not set to owner/name");
  }
  const number = await readQueuedPullRequestNumber(env);
  return findPullRequestAuthorId({ fetch: fetchFunction, ...(token === undefined ? {} : { token }) }, repository, number);
}
