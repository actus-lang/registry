import { describe, expect, it } from "vitest";
import type { CheckRunInfo, PullRequestInfo, WorkflowRunInfo } from "../../../src/service/github-app/index.js";
import { findingFromAnnotation } from "../../../src/service/status/findings.js";
import { REPOSITORY_FILES } from "../../fixtures.js";
import { ServiceWorld } from "../service-world.js";

const HEAD = "1".repeat(40);
const MERGE = "2".repeat(40);
const ARCHIVE = "https://packages.example.com/work/wire/1.0.0.tar";

const OPEN: PullRequestInfo = {
  number: 7,
  url: "https://github.com/actus-lang/registry-index/pull/7",
  title: "feat: publish work/wire 1.0.0",
  state: "open",
  merged: false,
  headRef: "publish/work-wire-1.0.0",
  headSha: HEAD,
};
const MERGED: PullRequestInfo = { ...OPEN, state: "closed", merged: true, mergeCommit: MERGE };

interface Scenario {
  readonly pullRequest?: PullRequestInfo;
  readonly check?: CheckRunInfo;
  readonly publishRun?: WorkflowRunInfo;
  readonly archiveStatus?: number;
}

async function statusOf(scenario: Scenario): Promise<{ status: number; body: Record<string, unknown>; world: ServiceWorld }> {
  const world = new ServiceWorld();
  world.github.files.set("config.json", REPOSITORY_FILES["config.json"] ?? "");
  const pullRequest = scenario.pullRequest ?? OPEN;
  world.github.pullRequests.set(7, pullRequest);
  if (scenario.check !== undefined) world.github.checkRuns.set(`${HEAD}/verify`, scenario.check);
  if (scenario.publishRun !== undefined) world.github.workflowRuns.set(`${MERGE}/publish`, scenario.publishRun);
  world.answer = (request) => (request.url === ARCHIVE && request.method === "HEAD" ? new Response(null, { status: scenario.archiveStatus ?? 404 }) : new Response("no", { status: 404 }));
  const response = await world.call("GET", "/v1/publications/7");
  return { status: response.status, body: (await response.json()) as Record<string, unknown>, world };
}

describe("GET /v1/publications/{number}", () => {
  it("is checking while the check has not run or has not finished", async () => {
    expect((await statusOf({})).body).toEqual({ state: "checking", url: OPEN.url, findings: [] });
    const running = await statusOf({ check: { status: "in_progress", annotations: [] } });
    expect(running.body["state"]).toBe("checking");
  });

  it("is merging when the check passed and the pull request is open", async () => {
    const answer = await statusOf({ check: { status: "completed", conclusion: "success", annotations: [] } });
    expect(answer.body).toEqual({ state: "merging", url: OPEN.url, findings: [] });
  });

  it("is refused with the findings parsed from the annotations", async () => {
    const answer = await statusOf({
      check: {
        status: "completed",
        conclusion: "failure",
        annotations: ["TAG_MOVED: tag v1.0.0 names commit abc, not the recorded def: the tag was moved", "REBUILD_MISMATCH: field sha256 differs: a: b"],
      },
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({
      state: "refused",
      url: OPEN.url,
      findings: [
        { code: "TAG_MOVED", message: "tag v1.0.0 names commit abc, not the recorded def: the tag was moved" },
        { code: "REBUILD_MISMATCH", message: "field sha256 differs: a: b" },
      ],
    });
  });

  it("is still refused when the pull request was closed after the failed check", async () => {
    const answer = await statusOf({ pullRequest: { ...OPEN, state: "closed" }, check: { status: "completed", conclusion: "failure", annotations: ["PATH_SHAPE: bad"] } });
    expect(answer.body["state"]).toBe("refused");
  });

  it("is failed when the pull request was closed without being merged", async () => {
    const answer = await statusOf({ pullRequest: { ...OPEN, state: "closed" }, check: { status: "completed", conclusion: "success", annotations: [] } });
    expect(answer.body).toEqual({ state: "failed", url: OPEN.url, findings: [] });
  });

  it("is publishing after the merge while the publish run is missing or running", async () => {
    const passed: CheckRunInfo = { status: "completed", conclusion: "success", annotations: [] };
    expect((await statusOf({ pullRequest: MERGED, check: passed })).body["state"]).toBe("publishing");
    const running = await statusOf({ pullRequest: MERGED, check: passed, publishRun: { status: "in_progress" } });
    expect(running.body["state"]).toBe("publishing");
  });

  it("is publishing when the publish run succeeded but the archive does not answer yet", async () => {
    const answer = await statusOf({ pullRequest: MERGED, publishRun: { status: "completed", conclusion: "success" }, archiveStatus: 404 });
    expect(answer.body["state"]).toBe("publishing");
  });

  it("is published, with the archive address, when the archive answers a HEAD request", async () => {
    const answer = await statusOf({ pullRequest: MERGED, publishRun: { status: "completed", conclusion: "success" }, archiveStatus: 200 });
    expect(answer.body).toEqual({ state: "published", url: ARCHIVE, findings: [] });
    expect(answer.world.network.requests.map((request) => `${request.method} ${request.url}`)).toEqual([`HEAD ${ARCHIVE}`]);
  });

  it("is failed when the publish run failed", async () => {
    const answer = await statusOf({ pullRequest: MERGED, publishRun: { status: "completed", conclusion: "failure" } });
    expect(answer.body["state"]).toBe("failed");
  });

  it("is published when the archive answers, although the latest publish run attempt failed", async () => {
    const answer = await statusOf({ pullRequest: MERGED, publishRun: { status: "completed", conclusion: "failure" }, archiveStatus: 200 });
    expect(answer.body).toEqual({ state: "published", url: ARCHIVE, findings: [] });
  });

  it("is failed when the publish run failed and the archive does not answer", async () => {
    const answer = await statusOf({ pullRequest: MERGED, publishRun: { status: "completed", conclusion: "failure" }, archiveStatus: 404 });
    expect(answer.body["state"]).toBe("failed");
  });

  it("answers 404 for a pull request that is not a publication, one that does not exist, and a bad number", async () => {
    const other = await statusOf({ pullRequest: { ...OPEN, headRef: "fix/typo" } });
    expect(other.status).toBe(404);
    const world = new ServiceWorld();
    expect((await world.call("GET", "/v1/publications/9")).status).toBe(404);
    expect((await world.call("GET", "/v1/publications/abc")).status).toBe(404);
  });
});

describe("findingFromAnnotation", () => {
  it("takes the code before the first colon and keeps the rest", () => {
    expect(findingFromAnnotation("::error::INDEX_VERSION_EXISTS: index/work/wire: version 1.0.0: twice")).toEqual({
      code: "INDEX_VERSION_EXISTS",
      message: "index/work/wire: version 1.0.0: twice",
    });
  });

  it("reports an annotation in another form whole", () => {
    expect(findingFromAnnotation("Process completed with exit code 1.")).toEqual({ code: "CHECK_FAILED", message: "Process completed with exit code 1." });
  });
});
