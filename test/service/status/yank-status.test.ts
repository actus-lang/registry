import { describe, expect, it } from "vitest";
import type { CheckRunInfo, PullRequestInfo } from "../../../src/service/github-app/index.js";
import { ServiceWorld } from "../service-world.js";

const HEAD = "1".repeat(40);
const MERGE = "2".repeat(40);

const OPEN: PullRequestInfo = {
  number: 7,
  url: "https://github.com/actus-lang/registry-index/pull/7",
  title: "fix: yank work/wire 1.0.0",
  state: "open",
  merged: false,
  headRef: "yank/work-wire-1.0.0",
  headSha: HEAD,
};

async function statusOf(pullRequest: PullRequestInfo, check?: CheckRunInfo): Promise<{ status: number; body: Record<string, unknown> }> {
  const world = new ServiceWorld();
  world.github.pullRequests.set(7, pullRequest);
  if (check !== undefined) world.github.checkRuns.set(`${HEAD}/verify`, check);
  const response = await world.call("GET", "/v1/publications/7");
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** REQ ADR-0145 [Y2]: GET /v1/publications/<number> answers for the pull request of a yank. */
describe("GET /v1/publications/{number} for a yank", () => {
  it("is checking while the check has not run, then merging when it passed", async () => {
    expect((await statusOf(OPEN)).body).toEqual({ state: "checking", url: OPEN.url, findings: [] });
    const passed: CheckRunInfo = { status: "completed", conclusion: "success", annotations: [] };
    expect((await statusOf(OPEN, passed)).body).toEqual({ state: "merging", url: OPEN.url, findings: [] });
  });

  it("is published, with the pull request as its address, once the pull request is merged: no archive is awaited", async () => {
    const answer = await statusOf({ ...OPEN, state: "closed", merged: true, mergeCommit: MERGE });
    expect(answer).toEqual({ status: 200, body: { state: "published", url: OPEN.url, findings: [] } });
  });

  it("is refused with the findings of the check", async () => {
    const failed: CheckRunInfo = { status: "completed", conclusion: "failure", annotations: ["AUTHOR_NOT_ALLOWED: account 42 is not the owner account of work"] };
    const answer = await statusOf(OPEN, failed);
    expect(answer.body).toEqual({
      state: "refused",
      url: OPEN.url,
      findings: [{ code: "AUTHOR_NOT_ALLOWED", message: "account 42 is not the owner account of work" }],
    });
  });

  it("is failed when the pull request was closed without a merge", async () => {
    expect((await statusOf({ ...OPEN, state: "closed" })).body["state"]).toBe("failed");
  });

  it("still answers 404 for a pull request that is neither a publication nor a yank", async () => {
    expect((await statusOf({ ...OPEN, headRef: "feature/x" })).status).toBe(404);
  });
});
