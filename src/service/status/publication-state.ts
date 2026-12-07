import type { CheckRunInfo, PullRequestInfo, WorkflowRunInfo } from "../github-app/client.js";

/** The outcome of a publication as `actus publish` reports it ([P4]). */
export type PublicationState = "checking" | "refused" | "merging" | "publishing" | "published" | "failed";

export interface PublicationFacts {
  readonly pullRequest: PullRequestInfo;
  readonly check: CheckRunInfo | undefined;
  /** The `publish` run of the merge commit, once there is a merge commit. */
  readonly publishRun: WorkflowRunInfo | undefined;
  /** True when the archive answers at its download URL. */
  readonly archiveAvailable: boolean;
}

function afterMerge(facts: PublicationFacts): PublicationState {
  const run = facts.publishRun;
  if (run?.status !== "completed") return "publishing";
  if (run.conclusion !== "success") return "failed";
  return facts.archiveAvailable ? "published" : "publishing";
}

/**
 * The state of a publication from what GitHub reports. A failed check is a refusal, even when the
 * pull request was closed afterwards; a closed pull request without a failed check is a failure.
 */
export function publicationState(facts: PublicationFacts): PublicationState {
  const { check, pullRequest } = facts;
  if (check?.status === "completed" && check.conclusion !== "success") return "refused";
  if (pullRequest.merged) return afterMerge(facts);
  if (pullRequest.state === "closed") return "failed";
  return check?.status === "completed" ? "merging" : "checking";
}
