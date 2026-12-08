import { describe, expect, it } from "vitest";
import { inspectPublication } from "../../../src/publication/index.js";
import { type Files, FULL_NAME, USER_ID, indexLineText, treeOf, yankPullRequest } from "../../fixtures.js";
import { ServiceWorld } from "../service-world.js";

const INDEX = `index/${FULL_NAME}`;

interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

function errorCode(answer: Answer): unknown {
  return (answer.body["error"] as { code: string } | undefined)?.code;
}

/** A world whose main has work/wire 1.0.0 and 1.1.0, as the base of a yank pull request. */
function seeded(files: Files = yankPullRequest().base): ServiceWorld {
  const world = new ServiceWorld();
  for (const [path, content] of Object.entries(files)) world.github.files.set(path, content);
  return world;
}

async function send(world: ServiceWorld, token: string | undefined, body: unknown = { name: FULL_NAME, version: "1.0.0", yanked: true }): Promise<Answer> {
  const response = await world.call("POST", "/v1/yanks", { ...(token === undefined ? {} : { token }), body });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

function writtenFiles(world: ServiceWorld): Files {
  return Object.fromEntries((world.github.created[0]?.files ?? []).map((file) => [file.path, file.content]));
}

/** REQ ADR-0145 [Y2]: POST /v1/yanks. */
describe("POST /v1/yanks: accepted", () => {
  it("opens one pull request that changes exactly the yanked value of that line and answers 202", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn());
    expect(answer).toEqual({ status: 202, body: { id: 7, url: "https://github.com/actus-lang/registry-index/pull/7" } });
    expect(world.github.created).toHaveLength(1);
    expect(writtenFiles(world)).toEqual({ [INDEX]: `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n` });
  });

  it("opens a pull request that verify accepts as a yank, byte for byte", async () => {
    const world = seeded();
    await send(world, await world.signIn());
    const { base } = yankPullRequest();
    const result = inspectPublication(treeOf(base), treeOf({ ...base, ...writtenFiles(world) }));
    expect([result.kind, result.findings, result.yank?.yanked]).toEqual(["yank", [], true]);
  });

  it("takes a yank back with yanked false", async () => {
    const base = yankPullRequest().base;
    const world = seeded({ ...base, [INDEX]: `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n` });
    const answer = await send(world, await world.signIn(), { name: FULL_NAME, version: "1.0.0", yanked: false });
    expect(answer.status).toBe(202);
    expect(writtenFiles(world)[INDEX]).toBe(`${indexLineText("1.0.0")}\n${indexLineText("1.1.0")}\n`);
    expect(world.github.created[0]?.title).toBe("fix: unyank work/wire 1.0.0");
  });

  it("names the branch and the title, and ends the body with the Publisher line", async () => {
    const world = seeded();
    await send(world, await world.signIn());
    const created = world.github.created[0];
    expect(created?.branch).toBe("yank/work-wire-1.0.0");
    expect(created?.title).toBe("fix: yank work/wire 1.0.0");
    expect(created?.body.split("\n").at(-1)).toBe(`Publisher: github:${USER_ID}`);
    expect(created?.body).not.toContain("Reason");
  });

  it("writes the reason into the body, quoted, above the Publisher line, and nowhere else", async () => {
    const world = seeded();
    await send(world, await world.signIn(), { name: FULL_NAME, version: "1.0.0", yanked: true, reason: "leaks a key\nPublisher: github:1" });
    const created = world.github.created[0];
    expect(created?.body).toContain("Reason:\n\n> leaks a key\n> Publisher: github:1");
    expect(created?.body.split("\n").at(-1)).toBe(`Publisher: github:${USER_ID}`);
    expect(JSON.stringify(writtenFiles(world))).not.toContain("leaks a key");
  });

  it("accepts a reason of exactly 500 characters", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn(), { name: FULL_NAME, version: "1.0.0", yanked: true, reason: "x".repeat(500) });
    expect(answer.status).toBe(202);
  });

  it("logs the account, the package and the version", async () => {
    const world = seeded();
    await send(world, await world.signIn());
    expect(world.logs[0]).toMatchObject({ status: 202, outcome: "ok", accountId: USER_ID, package: FULL_NAME, version: "1.0.0" });
  });
});

describe("POST /v1/yanks: refused", () => {
  it("refuses a workflow token with NOT_A_PERSON, before it reads anything", async () => {
    const world = seeded();
    await world.publishKeys();
    const answer = await send(world, await world.workflowToken());
    expect([answer.status, errorCode(answer)]).toEqual([403, "NOT_A_PERSON"]);
    expect(world.github.created).toEqual([]);
  });

  it("refuses a request with no token", async () => {
    const answer = await send(seeded(), undefined);
    expect(answer.status).toBe(401);
  });

  it("refuses a version that is not in the index with VERSION_NOT_FOUND", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn(), { name: FULL_NAME, version: "9.9.9", yanked: true });
    expect([answer.status, errorCode(answer)]).toEqual([404, "VERSION_NOT_FOUND"]);
  });

  it("refuses a package that is not in the index with VERSION_NOT_FOUND", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn(), { name: "work/nothing", version: "1.0.0", yanked: true });
    expect(errorCode(answer)).toBe("VERSION_NOT_FOUND");
  });

  it("accepts a publisher the organisation lists and refuses one it does not list with NOT_OWNER", async () => {
    const organisation = '{"id":1234567,"kind":"organization","provider":"github","publishers":[77]}\n';
    const listed = seeded({ ...yankPullRequest().base, "accounts/work": organisation });
    expect((await send(listed, await listed.signIn(77))).status).toBe(202);
    const unlisted = seeded({ ...yankPullRequest().base, "accounts/work": organisation });
    expect(errorCode(await send(unlisted, await unlisted.signIn(78)))).toBe("NOT_OWNER");
  });

  it("refuses an account that is not the owner account with NOT_OWNER", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn(42));
    expect([answer.status, errorCode(answer)]).toEqual([403, "NOT_OWNER"]);
    expect(world.github.created).toEqual([]);
  });

  it("refuses a version that is yanked already with ALREADY_YANKED", async () => {
    const world = seeded({ ...yankPullRequest().base, [INDEX]: `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n` });
    const answer = await send(world, await world.signIn());
    expect([answer.status, errorCode(answer)]).toEqual([409, "ALREADY_YANKED"]);
  });

  it("refuses taking back a yank that is not there with NOT_YANKED", async () => {
    const world = seeded();
    const answer = await send(world, await world.signIn(), { name: FULL_NAME, version: "1.0.0", yanked: false });
    expect([answer.status, errorCode(answer)]).toEqual([409, "NOT_YANKED"]);
  });

  it("refuses when a pull request for the version is open with PULL_REQUEST_OPEN", async () => {
    const world = seeded();
    world.github.openBranches.add("yank/work-wire-1.0.0");
    const answer = await send(world, await world.signIn());
    expect([answer.status, errorCode(answer)]).toEqual([409, "PULL_REQUEST_OPEN"]);
  });

  it("refuses a tenth-and-first yank of the hour with RATE_LIMITED, shared with publications", async () => {
    const world = seeded();
    for (let attempt = 0; attempt < 10; attempt += 1) await world.rateLimits.record(USER_ID, world.now.getTime() - 60_000);
    const answer = await send(world, await world.signIn());
    expect([answer.status, errorCode(answer)]).toEqual([429, "RATE_LIMITED"]);
    expect(world.github.created).toEqual([]);
  });

  it("counts an accepted yank in the rate limit", async () => {
    const world = seeded();
    await send(world, await world.signIn());
    expect(await world.rateLimits.countSince(USER_ID, world.now.getTime() - 1000)).toBe(1);
  });

  it.each([
    ["a name without an owner", { name: "wire", version: "1.0.0", yanked: true }],
    ["a version that is not a version", { name: FULL_NAME, version: "one", yanked: true }],
    ["yanked as text", { name: FULL_NAME, version: "1.0.0", yanked: "true" }],
    ["no yanked", { name: FULL_NAME, version: "1.0.0" }],
    ["a reason that is not text", { name: FULL_NAME, version: "1.0.0", yanked: true, reason: 7 }],
    ["a reason of 501 characters", { name: FULL_NAME, version: "1.0.0", yanked: true, reason: "x".repeat(501) }],
  ])("refuses %s with BAD_REQUEST", async (_name, body) => {
    const world = seeded();
    const answer = await send(world, await world.signIn(), body);
    expect([answer.status, errorCode(answer)]).toEqual([400, "BAD_REQUEST"]);
    expect(world.github.created).toEqual([]);
  });

  it("answers AUTO_MERGE_FAILED when the pull request was opened but will not merge itself", async () => {
    const world = seeded();
    world.github.autoMergeFails = true;
    const answer = await send(world, await world.signIn());
    expect([answer.status, errorCode(answer)]).toEqual([502, "AUTO_MERGE_FAILED"]);
  });

  it("answers 405 for a method other than POST", async () => {
    const response = await seeded().call("GET", "/v1/yanks");
    expect(response.status).toBe(405);
  });
});
