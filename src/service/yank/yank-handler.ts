import { encodeUtf8 } from "../../bytes/index.js";
import { parseIndexFile } from "../../index/index.js";
import { mayActForOwner } from "../../identity/index.js";
import { authenticate } from "../auth/authenticate.js";
import { principalAccountId, publisherValue } from "../auth/principal.js";
import type { ServiceDependencies } from "../dependencies.js";
import type { Env } from "../env.js";
import { AutoMergeNotEnabledError } from "../github-app/client.js";
import { jsonResponse } from "../json-response.js";
import { readIndexState } from "../publish/index-state.js";
import { takeRateLimit } from "../rate-limit/check-rate-limit.js";
import { readJsonObject } from "../request-body.js";
import type { RequestContext } from "../request-context.js";
import { ServiceError } from "../service-error.js";
import { type YankRequest, parseYankRequest } from "./request.js";
import { yankBranch, yankPullRequest, yankedIndexText } from "./yank-files.js";

/** The yank flag of `version` on `main`, or `undefined` when the index has no such version. */
function currentFlag(indexText: string, request: YankRequest): boolean | undefined {
  const lines = parseIndexFile(encodeUtf8(indexText), `${request.owner}/${request.packageName}`);
  if (!lines.ok) return undefined;
  return lines.value.find((entry) => entry.line.version === request.version)?.line.yanked;
}

async function openPullRequest(request: YankRequest, indexText: string, publisher: string, dependencies: ServiceDependencies): Promise<Response> {
  const indexPath = `index/${request.owner}/${request.packageName}`;
  const content = yankedIndexText(indexText, request.version, request.yanked);
  try {
    const created = await dependencies.github.createPullRequest(yankPullRequest(request, indexPath, content, publisher));
    return jsonResponse({ id: created.number, url: created.url }, 202);
  } catch (error) {
    if (!(error instanceof AutoMergeNotEnabledError)) throw error;
    const message = `the pull request ${error.pullRequest.url} was opened, but it will not merge itself; a maintainer can merge or close it`;
    throw new ServiceError(502, "AUTO_MERGE_FAILED", message);
  }
}

/**
 * ADR-0145 [Y2]: `POST /v1/yanks`. The checks run in this order, and the first failure is the
 * answer: who sends it (a registry token, never a workflow: `NOT_A_PERSON`), the form of the body,
 * the version is in the index on `main` (`VERSION_NOT_FOUND`), the account of the token is the
 * owner account or a publisher its organization lists (`NOT_OWNER`), the line does not already
 * have that value (`ALREADY_YANKED`, `NOT_YANKED`), the rate limit shared with publications, and
 * no open pull request for the
 * version (`PULL_REQUEST_OPEN`). Then it opens the pull request and answers 202.
 */
export async function yank(request: Request, env: Env, dependencies: ServiceDependencies, context: RequestContext): Promise<Response> {
  const principal = await authenticate(request, env.OIDC_AUDIENCE, dependencies);
  context.accountId = principalAccountId(principal);
  if (principal.kind !== "session") {
    throw new ServiceError(403, "NOT_A_PERSON", "a yank is the decision of a person; sign in with actus login, a workflow cannot yank");
  }
  const parsed = parseYankRequest(await readJsonObject(request));
  const { owner, packageName, version, yanked } = parsed;
  context.package = `${owner}/${packageName}`;
  context.version = version;
  const state = await readIndexState(dependencies.github, owner, packageName);
  const flag = currentFlag(state.indexText, parsed);
  if (flag === undefined) throw new ServiceError(404, "VERSION_NOT_FOUND", `${owner}/${packageName} ${version} is not in the index`);
  if (state.account === undefined || !mayActForOwner(state.account, principal.accountId)) {
    throw new ServiceError(403, "NOT_OWNER", `account ${principal.accountId} may not yank for ${owner}: it is not the owner account, nor a publisher the organization lists`);
  }
  if (flag === yanked) {
    const code = yanked ? "ALREADY_YANKED" : "NOT_YANKED";
    throw new ServiceError(409, code, `${owner}/${packageName} ${version} is ${yanked ? "already" : "not"} yanked`);
  }
  await takeRateLimit(dependencies.rateLimits, principalAccountId(principal), dependencies.now());
  if (await dependencies.github.hasOpenPullRequest(yankBranch(owner, packageName, version))) {
    throw new ServiceError(409, "PULL_REQUEST_OPEN", `a pull request for ${owner}/${packageName} ${version} is already open`);
  }
  return openPullRequest(parsed, state.indexText, publisherValue(principal), dependencies);
}
