import type { ServiceDependencies } from "../dependencies.js";
import type { PullRequestInfo } from "../github-app/client.js";
import { jsonResponse } from "../json-response.js";
import { ServiceError } from "../service-error.js";
import { archiveUrl } from "./archive-url.js";
import { findingFromAnnotation } from "./findings.js";
import { type PublicationFacts, publicationState } from "./publication-state.js";

const NUMBER = /^[1-9][0-9]{0,9}$/;
const CHECK_NAME = "verify";
const PUBLISH_WORKFLOW = "publish";
const PUBLICATION_BRANCH_PREFIX = "publish/";
const YANK_BRANCH_PREFIX = "yank/";

async function archiveAnswers(dependencies: ServiceDependencies, url: string): Promise<boolean> {
  try {
    const response = await dependencies.fetch(url, { method: "HEAD" });
    return response.ok;
  } catch {
    return false;
  }
}

async function collectFacts(pullRequest: PullRequestInfo, dependencies: ServiceDependencies): Promise<PublicationFacts & { archive?: string }> {
  const check = await dependencies.github.getCheckRun(pullRequest.headSha, CHECK_NAME);
  if (pullRequest.headRef.startsWith(YANK_BRANCH_PREFIX)) {
    return { pullRequest, check, publishRun: undefined, archiveAvailable: pullRequest.merged };
  }
  if (pullRequest.mergeCommit === undefined) return { pullRequest, check, publishRun: undefined, archiveAvailable: false };
  const archive = await archiveUrl(dependencies.github, pullRequest.title);
  const archiveAvailable = archive !== undefined && (await archiveAnswers(dependencies, archive));
  const publishRun = archiveAvailable ? undefined : await dependencies.github.getWorkflowRun(pullRequest.mergeCommit, PUBLISH_WORKFLOW);
  return { pullRequest, check, publishRun, archiveAvailable, ...(archive === undefined ? {} : { archive }) };
}

/**
 * [P4]: `GET /v1/publications/{number}` reads the pull request, its check `verify` with the
 * annotations as findings, the `publish` run of the merge commit, and the download URL of the
 * archive. `url` is the archive when it is published, otherwise the pull request.
 */
export async function publicationStatus(number: string, dependencies: ServiceDependencies): Promise<Response> {
  const notFound = new ServiceError(404, "NOT_FOUND", `there is no publication ${number}`);
  if (!NUMBER.test(number)) throw notFound;
  const pullRequest = await dependencies.github.getPullRequest(Number(number));
  if (pullRequest === undefined || !(pullRequest.headRef.startsWith(PUBLICATION_BRANCH_PREFIX) || pullRequest.headRef.startsWith(YANK_BRANCH_PREFIX))) throw notFound;
  const facts = await collectFacts(pullRequest, dependencies);
  const state = publicationState(facts);
  const findings = state === "refused" ? (facts.check?.annotations ?? []).map(findingFromAnnotation) : [];
  const url = state === "published" ? (facts.archive ?? pullRequest.url) : pullRequest.url;
  return jsonResponse({ state, url, findings });
}
