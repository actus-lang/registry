import { encodeUtf8 } from "../../bytes/index.js";
import type { CheckRunInfo, PullRequestInfo, WorkflowRunInfo } from "./client.js";
import { type GitHubApi, asObject, assertOk, parseAnswer, textField } from "./github-api.js";

const RAW = "application/vnd.github.raw+json";
const STATUSES = ["queued", "in_progress", "completed"] as const;

type RunStatus = (typeof STATUSES)[number];

function runStatus(fields: Record<string, unknown>): RunStatus {
  const status = fields["status"];
  return STATUSES.find((name) => name === status) ?? "queued";
}

function optionalText(fields: Record<string, unknown>, key: string): string | undefined {
  const value = fields[key];
  return typeof value === "string" ? value : undefined;
}

/** The bytes of a file on `main`. */
export async function readIndexFile(api: GitHubApi, repository: string, path: string): Promise<Uint8Array | undefined> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const route = `/repos/${repository}/contents/${encoded}?ref=main`;
  const answer = await api.call("GET", route, undefined, RAW);
  if (answer.status === 404) return undefined;
  assertOk("GET", route, answer);
  return encodeUtf8(answer.text);
}

export async function hasOpenPullRequest(api: GitHubApi, repository: string, branch: string): Promise<boolean> {
  const owner = repository.split("/")[0] ?? "";
  const head = encodeURIComponent(`${owner}:${branch}`);
  const route = `/repos/${repository}/pulls?state=open&head=${head}&per_page=1`;
  const answer = await api.call("GET", route);
  const list = parseAnswer("GET", route, answer);
  return Array.isArray(list) && list.length > 0;
}

export async function readPullRequest(api: GitHubApi, repository: string, number: number): Promise<PullRequestInfo | undefined> {
  const pull = await api.json("GET", `/repos/${repository}/pulls/${number}`);
  if (pull === undefined) return undefined;
  const head = asObject(pull["head"]);
  const mergeCommit = optionalText(pull, "merge_commit_sha");
  const merged = pull["merged"] === true;
  return {
    number,
    url: textField(pull, "html_url"),
    title: textField(pull, "title"),
    state: pull["state"] === "open" ? "open" : "closed",
    merged,
    ...(merged && mergeCommit !== undefined ? { mergeCommit } : {}),
    headRef: textField(head, "ref"),
    headSha: textField(head, "sha"),
  };
}

async function readAnnotations(api: GitHubApi, repository: string, checkRunId: number): Promise<string[]> {
  const route = `/repos/${repository}/check-runs/${checkRunId}/annotations?per_page=100`;
  const list = parseAnswer("GET", route, await api.call("GET", route));
  if (!Array.isArray(list)) return [];
  return list
    .map(asObject)
    .filter((annotation) => annotation["annotation_level"] === "failure")
    .map((annotation) => optionalText(annotation, "message") ?? "");
}

export async function readCheckRun(api: GitHubApi, repository: string, commit: string, name: string): Promise<CheckRunInfo | undefined> {
  const route = `/repos/${repository}/commits/${commit}/check-runs?check_name=${encodeURIComponent(name)}&per_page=1`;
  const runs = (await api.json("GET", route))?.["check_runs"];
  const run = Array.isArray(runs) ? asObject(runs[0]) : {};
  const id = run["id"];
  if (typeof id !== "number") return undefined;
  const conclusion = optionalText(run, "conclusion");
  const status = runStatus(run);
  const annotations = status === "completed" ? await readAnnotations(api, repository, id) : [];
  return { status, ...(conclusion === undefined ? {} : { conclusion }), annotations };
}

export async function readWorkflowRun(api: GitHubApi, repository: string, commit: string, name: string): Promise<WorkflowRunInfo | undefined> {
  const route = `/repos/${repository}/actions/runs?head_sha=${commit}&per_page=100`;
  const runs = (await api.json("GET", route))?.["workflow_runs"];
  const run = Array.isArray(runs) ? runs.map(asObject).find((entry) => entry["name"] === name) : undefined;
  if (run === undefined) return undefined;
  const conclusion = optionalText(run, "conclusion");
  return { status: runStatus(run), ...(conclusion === undefined ? {} : { conclusion }) };
}
