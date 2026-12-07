import { AutoMergeNotEnabledError, type CreatedPullRequest, type NewPullRequest } from "./client.js";
import { type GitHubApi, asObject, assertOk, textField } from "./github-api.js";

const BASE_BRANCH = "main";
const FILE_MODE = "100644";
const GRAPHQL = "/graphql";

const ENABLE_AUTO_MERGE = `mutation($pullRequestId: ID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: SQUASH }) { clientMutationId }
}`;

/** The commit of `main` and the tree it points to. */
async function readMain(api: GitHubApi, repo: string): Promise<{ commit: string; tree: string }> {
  const ref = await api.json("GET", `${repo}/git/ref/heads/${BASE_BRANCH}`);
  const commit = textField(asObject(ref?.["object"]), "sha");
  const detail = await api.json("GET", `${repo}/git/commits/${commit}`);
  return { commit, tree: textField(asObject(detail?.["tree"]), "sha") };
}

async function commitFiles(api: GitHubApi, repo: string, request: NewPullRequest): Promise<string> {
  const main = await readMain(api, repo);
  const entries = request.files.map((file) => ({ path: file.path, mode: FILE_MODE, type: "blob", content: file.content }));
  const tree = await api.json("POST", `${repo}/git/trees`, { base_tree: main.tree, tree: entries });
  const commit = await api.json("POST", `${repo}/git/commits`, {
    message: request.title,
    tree: textField(tree ?? {}, "sha"),
    parents: [main.commit],
  });
  return textField(commit ?? {}, "sha");
}

/** Points the branch at the commit. A branch left over from a closed pull request (422) is moved. */
async function pointBranch(api: GitHubApi, repo: string, branch: string, commit: string): Promise<void> {
  const created = await api.call("POST", `${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit });
  if (created.status === 422) {
    const route = `${repo}/git/refs/heads/${branch}`;
    assertOk("PATCH", route, await api.call("PATCH", route, { sha: commit, force: true }));
    return;
  }
  assertOk("POST", `${repo}/git/refs`, created);
}

async function enableAutoMerge(api: GitHubApi, nodeId: string, created: CreatedPullRequest): Promise<void> {
  const answer = await api.call("POST", GRAPHQL, { query: ENABLE_AUTO_MERGE, variables: { pullRequestId: nodeId } });
  let detail = `status ${answer.status}`;
  if (answer.status === 200) {
    const errors = asObject(JSON.parse(answer.text))["errors"];
    if (!Array.isArray(errors) || errors.length === 0) return;
    detail = errors.map((entry) => String(asObject(entry)["message"])).join("; ");
  }
  throw new AutoMergeNotEnabledError(created, detail);
}

/**
 * [P10], [P11]: one commit on a new branch from `main`, a pull request to `main`, and auto-merge
 * with the squash method, which puts the pull request into the merge queue when `verify` passes.
 */
export async function createPublicationPullRequest(api: GitHubApi, repository: string, request: NewPullRequest): Promise<CreatedPullRequest> {
  const repo = `/repos/${repository}`;
  const commit = await commitFiles(api, repo, request);
  await pointBranch(api, repo, request.branch, commit);
  const pull = await api.json("POST", `${repo}/pulls`, {
    title: request.title,
    head: request.branch,
    base: BASE_BRANCH,
    body: request.body,
  });
  const fields = pull ?? {};
  const number = fields["number"];
  if (typeof number !== "number") throw new Error("GitHub pull request: unexpected answer");
  const created = { number, url: textField(fields, "html_url") };
  await enableAutoMerge(api, textField(fields, "node_id"), created);
  return created;
}
