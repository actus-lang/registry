import { readFile } from "node:fs/promises";
import type { PullRequestDetails } from "../../github/index.js";
import type { ActionEnvironment } from "./inputs.js";

/**
 * The numeric GitHub id of the author of the pull request, from `pull_request.user.id` of the
 * event payload that `GITHUB_EVENT_PATH` names (ADR-0142 [O6]). It throws when the run has no such
 * payload, so a verify run that is not a pull request fails instead of guessing an author.
 */
export async function readPullRequestAuthorId(env: ActionEnvironment): Promise<number> {
  return (await readPullRequestDetails(env)).authorId;
}

/** The author (id, login, type) and the body of `pull_request` of the event payload (ADR-0143 [P12]). */
export async function readPullRequestDetails(env: ActionEnvironment): Promise<PullRequestDetails> {
  const path = env["GITHUB_EVENT_PATH"];
  if (path === undefined || path === "") throw new Error("GITHUB_EVENT_PATH is not set: this action runs on a pull_request event");
  const payload: unknown = JSON.parse(await readFile(path, "utf8"));
  const pullRequest = fieldOf(payload, "pull_request");
  const user = fieldOf(pullRequest, "user");
  const id = fieldOf(user, "id");
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error("the event payload has no pull_request.user.id");
  }
  const text = (value: unknown): string => (typeof value === "string" ? value : "");
  return { authorId: id, login: text(fieldOf(user, "login")), type: text(fieldOf(user, "type")), body: text(fieldOf(pullRequest, "body")) };
}

function fieldOf(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : undefined;
}

/** `refs/heads/gh-readonly-queue/<base branch>/pr-<number>-<40 hex digits>`: the branch of a merge queue entry. */
const QUEUE_BRANCH = /^refs\/heads\/gh-readonly-queue\/.+\/pr-([1-9][0-9]{0,8})-[0-9a-f]{40}$/;

/** The pull request number in the name of a merge queue branch; `undefined` for any other form. */
export function pullRequestNumberOfQueueBranch(headRef: string): number | undefined {
  const digits = QUEUE_BRANCH.exec(headRef)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

/**
 * The number of the pull request a merge queue run is for, from `merge_group.head_ref` of the event
 * payload. It throws for a name that is not a queue branch of one pull request.
 */
export async function readQueuedPullRequestNumber(env: ActionEnvironment): Promise<number> {
  const path = env["GITHUB_EVENT_PATH"];
  if (path === undefined || path === "") throw new Error("GITHUB_EVENT_PATH is not set: this action runs on a pull_request or merge_group event");
  const payload: unknown = JSON.parse(await readFile(path, "utf8"));
  const headRef = fieldOf(fieldOf(payload, "merge_group"), "head_ref");
  const number = typeof headRef === "string" ? pullRequestNumberOfQueueBranch(headRef) : undefined;
  if (number === undefined) throw new Error("merge_group.head_ref is not the branch of one pull request in the merge queue");
  return number;
}
