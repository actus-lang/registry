import { authenticate } from "../auth/authenticate.js";
import { principalAccountId, publisherValue } from "../auth/principal.js";
import type { ServiceDependencies } from "../dependencies.js";
import type { Env } from "../env.js";
import { AutoMergeNotEnabledError } from "../github-app/client.js";
import { jsonResponse } from "../json-response.js";
import { takeRateLimit } from "../rate-limit/check-rate-limit.js";
import { readJsonObject } from "../request-body.js";
import type { RequestContext } from "../request-context.js";
import { ServiceError } from "../service-error.js";
import { type PublicationPlan, publicationBranch, publicationPullRequest } from "./publication-files.js";
import { readIndexState } from "./index-state.js";
import { checkPublisher, checkWorkflowRepository } from "./publisher.js";
import { resolveAccount, resolveSource } from "./records.js";
import { parsePublicationRequest } from "./request.js";

async function openPullRequest(plan: PublicationPlan, dependencies: ServiceDependencies): Promise<Response> {
  try {
    const created = await dependencies.github.createPullRequest(publicationPullRequest(plan));
    return jsonResponse({ id: created.number, url: created.url }, 202);
  } catch (error) {
    if (!(error instanceof AutoMergeNotEnabledError)) throw error;
    const message = `the pull request ${error.pullRequest.url} was opened, but it will not merge itself; a maintainer can merge or close it`;
    throw new ServiceError(502, "AUTO_MERGE_FAILED", message);
  }
}

/**
 * [P8] to [P11]: `POST /v1/publications`. The checks run in this order, and the first failure is
 * the answer: who sends it, the form of the publication, the index on `main` (the version is
 * new), the publisher, the source binding, the rate limit, and no open pull request for the
 * version. Then the service opens the pull request and answers 202.
 */
export async function publish(request: Request, env: Env, dependencies: ServiceDependencies, context: RequestContext): Promise<Response> {
  const principal = await authenticate(request, env.OIDC_AUDIENCE, dependencies);
  context.accountId = principalAccountId(principal);
  const parsed = parsePublicationRequest(await readJsonObject(request));
  const { owner, packageName, version } = parsed.line;
  context.package = `${owner}/${packageName}`;
  context.version = version;
  const state = await readIndexState(dependencies.github, owner, packageName);
  if (state.versions.includes(version)) {
    throw new ServiceError(409, "VERSION_EXISTS", `${owner}/${packageName} ${version} is already published`);
  }
  const account = await resolveAccount(state, owner, dependencies.directory);
  checkPublisher(principal, account.record, parsed.provenance);
  const source = await resolveSource(state, account.record, parsed.provenance, dependencies.directory);
  checkWorkflowRepository(principal, source.record);
  await takeRateLimit(dependencies.rateLimits, principalAccountId(principal), dependencies.now());
  if (await dependencies.github.hasOpenPullRequest(publicationBranch(owner, packageName, version))) {
    throw new ServiceError(409, "PULL_REQUEST_OPEN", `a pull request for ${owner}/${packageName} ${version} is already open`);
  }
  return openPullRequest({ request: parsed, state, account, source, publisher: publisherValue(principal) }, dependencies);
}
