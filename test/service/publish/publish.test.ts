import { describe, expect, it } from "vitest";
import { formatAccountRecord } from "../../../src/identity/index.js";
import { inspectPublication } from "../../../src/publication/index.js";
import {
  FIRST_PUBLICATION,
  type Files,
  FULL_NAME,
  OTHER_COMMIT,
  OWNER,
  REPOSITORY_ID,
  REPOSITORY_FILES,
  USER_ID,
  githubFor,
  indexLineText,
  provenanceText,
  secondVersion,
  treeOf,
} from "../../fixtures.js";
import { ServiceWorld } from "../service-world.js";
import { MemoryGitHubDirectory } from "../../../src/github/index.js";

interface Answer {
  readonly status: number;
  readonly body: Record<string, unknown>;
}

async function send(world: ServiceWorld, token: string | undefined, body: unknown = firstBody()): Promise<Answer> {
  const response = await world.call("POST", "/v1/publications", { ...(token === undefined ? {} : { token }), body });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

function firstBody(version = "1.0.0"): { index_line: string; provenance: string } {
  return { index_line: `${indexLineText(version)}\n`, provenance: provenanceText(version) };
}

function errorCode(answer: Answer): unknown {
  return (answer.body["error"] as { code: string } | undefined)?.code;
}

function seed(world: ServiceWorld, files: Files): void {
  for (const [path, content] of Object.entries(files)) world.github.files.set(path, content);
}

function writtenFiles(world: ServiceWorld): Files {
  const created = world.github.created[0];
  return Object.fromEntries((created?.files ?? []).map((file) => [file.path, file.content]));
}

describe("the first publication of a user owner", () => {
  it("opens one pull request with the files byte for byte as verify accepts them", async () => {
    const world = new ServiceWorld();
    seed(world, REPOSITORY_FILES);
    const token = await world.signIn();
    const answer = await send(world, token);
    expect(answer).toEqual({ status: 202, body: { id: 7, url: "https://github.com/actus-lang/registry-index/pull/7" } });
    expect(world.github.created).toHaveLength(1);
    expect(writtenFiles(world)).toEqual(FIRST_PUBLICATION);
    const head = { ...REPOSITORY_FILES, ...writtenFiles(world) };
    expect(inspectPublication(treeOf(REPOSITORY_FILES), treeOf(head)).findings).toEqual([]);
  });

  it("names the branch and the title, and ends the body with the Publisher line", async () => {
    const world = new ServiceWorld();
    await send(world, await world.signIn());
    const created = world.github.created[0];
    expect(created?.branch).toBe("publish/work-wire-1.0.0");
    expect(created?.title).toBe("feat: publish work/wire 1.0.0");
    expect(created?.body.split("\n").at(-1)).toBe(`Publisher: github:${USER_ID}`);
  });

  it("accepts the index line without its newline", async () => {
    const world = new ServiceWorld();
    const answer = await send(world, await world.signIn(), { index_line: indexLineText("1.0.0"), provenance: provenanceText("1.0.0") });
    expect(answer.status).toBe(202);
    expect(writtenFiles(world)["index/work/wire"]).toBe(`${indexLineText("1.0.0")}\n`);
  });

  it("logs the account, the package and the version", async () => {
    const world = new ServiceWorld();
    await send(world, await world.signIn());
    expect(world.logs[0]).toMatchObject({ status: 202, outcome: "ok", accountId: USER_ID, package: FULL_NAME, version: "1.0.0" });
  });
});

describe("a later version and a second package", () => {
  it("appends to the index file and leaves the other files alone", async () => {
    const world = new ServiceWorld();
    const { base, head } = secondVersion();
    seed(world, base);
    const answer = await send(world, await world.signIn(), firstBody("1.1.0"));
    expect(answer.status).toBe(202);
    const written = writtenFiles(world);
    expect(Object.keys(written).sort()).toEqual([`index/${FULL_NAME}`, `provenance/${FULL_NAME}/1.1.0.json`]);
    expect(written).toEqual({ [`index/${FULL_NAME}`]: head[`index/${FULL_NAME}`], [`provenance/${FULL_NAME}/1.1.0.json`]: head[`provenance/${FULL_NAME}/1.1.0.json`] });
    expect(inspectPublication(treeOf(base), treeOf({ ...base, ...written })).findings).toEqual([]);
  });

  it("appends the new name to the names file and adds a source record for a second package", async () => {
    const world = new ServiceWorld();
    seed(world, { ...REPOSITORY_FILES, ...FIRST_PUBLICATION });
    world.directory = githubFor("1.0.0").addRepository(OWNER, "net", { id: 777, ownerId: USER_ID });
    const line = indexLineText("1.0.0", { name: "work/net" });
    const provenance = provenanceText("1.0.0").replace("work/wire", "work/net");
    const answer = await send(world, await world.signIn(), { index_line: line, provenance });
    expect(answer.status).toBe(202);
    const written = writtenFiles(world);
    expect(written["owners/work"]).toBe("wire\nnet\n");
    expect(written["sources/work/net"]).toBe('{"provider":"github","repository_id":777}\n');
    expect(written["accounts/work"]).toBeUndefined();
    const base = { ...REPOSITORY_FILES, ...FIRST_PUBLICATION };
    expect(inspectPublication(treeOf(base), treeOf({ ...base, ...written })).findings).toEqual([]);
  });
});

describe("the publisher", () => {
  it("refuses a registry token of another account for a user owner", async () => {
    const world = new ServiceWorld();
    const answer = await send(world, await world.signIn(42));
    expect(answer.status).toBe(403);
    expect(errorCode(answer)).toBe("PUBLISHER_NOT_ALLOWED");
    expect(world.github.created).toEqual([]);
  });

  function organisationWorld(publishers: number[]): ServiceWorld {
    const world = new ServiceWorld();
    seed(world, { ...REPOSITORY_FILES, ...FIRST_PUBLICATION, "accounts/work": formatAccountRecord({ provider: "github", id: USER_ID, kind: "organization", publishers }) });
    return world;
  }

  it("lets an account in the publishers of an organisation publish", async () => {
    const world = organisationWorld([42, 43]);
    const answer = await send(world, await world.signIn(43), firstBody("1.1.0"));
    expect(answer.status).toBe(202);
    expect(world.github.created[0]?.body.split("\n").at(-1)).toBe("Publisher: github:43");
  });

  it("refuses an account that is not in the publishers of an organisation", async () => {
    const world = organisationWorld([42]);
    const answer = await send(world, await world.signIn(USER_ID), firstBody("1.1.0"));
    expect(answer.status).toBe(403);
    expect(errorCode(answer)).toBe("PUBLISHER_NOT_ALLOWED");
  });

  it("refuses a registry token for the first publication of an organisation, which has no publishers yet", async () => {
    const world = new ServiceWorld();
    world.directory = new MemoryGitHubDirectory()
      .addAccount(OWNER, { id: USER_ID, kind: "organization" })
      .addRepository(OWNER, "wire", { id: REPOSITORY_ID, ownerId: USER_ID });
    const answer = await send(world, await world.signIn(USER_ID));
    expect(errorCode(answer)).toBe("PUBLISHER_NOT_ALLOWED");
  });

  it("answers 401 without a token", async () => {
    expect((await send(new ServiceWorld(), undefined)).status).toBe(401);
  });
});

describe("a publication from GitHub Actions", () => {
  async function workflowWorld(): Promise<ServiceWorld> {
    const world = new ServiceWorld();
    await world.publishKeys();
    return world;
  }

  it("is accepted for a first publication when the repository, owner and commit match", async () => {
    const world = await workflowWorld();
    const answer = await send(world, await world.workflowToken());
    expect(answer.status).toBe(202);
    expect(writtenFiles(world)).toEqual(FIRST_PUBLICATION);
    expect(world.github.created[0]?.body.split("\n").at(-1)).toBe(`Publisher: github-workflow:${REPOSITORY_ID}`);
  });

  it("is accepted for an existing package bound to the repository", async () => {
    const world = await workflowWorld();
    seed(world, secondVersion().base);
    const answer = await send(world, await world.workflowToken(), firstBody("1.1.0"));
    expect(answer.status).toBe(202);
  });

  it("is refused when the repository owner is not the owner account", async () => {
    const world = await workflowWorld();
    const answer = await send(world, await world.workflowToken({ repository_owner_id: "42" }));
    expect(answer.status).toBe(403);
    expect(errorCode(answer)).toBe("OIDC_OWNER_MISMATCH");
  });

  it("is refused when the commit is not the commit of the provenance", async () => {
    const world = await workflowWorld();
    const answer = await send(world, await world.workflowToken({ sha: OTHER_COMMIT }));
    expect(answer.status).toBe(403);
    expect(errorCode(answer)).toBe("OIDC_COMMIT_MISMATCH");
    expect(world.github.created).toEqual([]);
  });

  it("is refused when the repository is not the bound repository", async () => {
    const world = await workflowWorld();
    seed(world, secondVersion().base);
    const answer = await send(world, await world.workflowToken({ repository_id: "999" }), firstBody("1.1.0"));
    expect(answer.status).toBe(403);
    expect(errorCode(answer)).toBe("OIDC_REPOSITORY_MISMATCH");
  });

  it("is accepted for the first publication of an organisation, whose publishers list does not apply", async () => {
    const world = await workflowWorld();
    world.directory = new MemoryGitHubDirectory()
      .addAccount(OWNER, { id: USER_ID, kind: "organization" })
      .addRepository(OWNER, "wire", { id: REPOSITORY_ID, ownerId: USER_ID });
    const answer = await send(world, await world.workflowToken());
    expect(answer.status).toBe(202);
    expect(world.github.created[0]?.body.split("\n").at(-1)).toBe(`Publisher: github-workflow:${REPOSITORY_ID}`);
  });

  it("is accepted for an organisation whose publishers do not list the workflow", async () => {
    const world = await workflowWorld();
    seed(world, { ...secondVersion().base, "accounts/work": formatAccountRecord({ provider: "github", id: USER_ID, kind: "organization", publishers: [42] }) });
    const answer = await send(world, await world.workflowToken(), firstBody("1.1.0"));
    expect(answer.status).toBe(202);
  });

  it("is refused on a first publication when the repository is not the one of the provenance", async () => {
    const world = await workflowWorld();
    const answer = await send(world, await world.workflowToken({ repository_id: "999" }));
    expect(errorCode(answer)).toBe("OIDC_REPOSITORY_MISMATCH");
  });
});

describe("what is refused before a pull request", () => {
  it("refuses a version that is in the index", async () => {
    const world = new ServiceWorld();
    seed(world, secondVersion().base);
    const answer = await send(world, await world.signIn(), firstBody("1.0.0"));
    expect(answer.status).toBe(409);
    expect(errorCode(answer)).toBe("VERSION_EXISTS");
  });

  it("refuses when a pull request for the version is open", async () => {
    const world = new ServiceWorld();
    world.github.openBranches.add("publish/work-wire-1.0.0");
    const answer = await send(world, await world.signIn());
    expect(answer.status).toBe(409);
    expect(errorCode(answer)).toBe("PULL_REQUEST_OPEN");
    expect(world.github.created).toEqual([]);
  });

  it("refuses a publication when the account used 10 in the last hour", async () => {
    const world = new ServiceWorld();
    const token = await world.signIn();
    for (let attempt = 0; attempt < 10; attempt += 1) await world.rateLimits.record(USER_ID, world.now.getTime() - 60_000);
    const answer = await send(world, token);
    expect(answer.status).toBe(429);
    expect(errorCode(answer)).toBe("RATE_LIMITED");
    expect(world.github.created).toEqual([]);
  });

  it("refuses a publication when the account used 50 in the last day", async () => {
    const world = new ServiceWorld();
    const token = await world.signIn();
    for (let attempt = 0; attempt < 50; attempt += 1) await world.rateLimits.record(USER_ID, world.now.getTime() - 2 * 3_600_000 - attempt);
    expect(errorCode(await send(world, token))).toBe("RATE_LIMITED");
  });

  it("accepts again once the hour has passed and records each accepted attempt", async () => {
    const world = new ServiceWorld();
    const token = await world.signIn(USER_ID, 3 * 86_400_000);
    for (let attempt = 0; attempt < 10; attempt += 1) await world.rateLimits.record(USER_ID, world.now.getTime() - 60_000);
    world.now = new Date(world.now.getTime() + 2 * 3_600_000);
    expect((await send(world, token)).status).toBe(202);
    expect(await world.rateLimits.countSince(USER_ID, world.now.getTime() - 1000)).toBe(1);
  });

  it("counts an account on its own", async () => {
    const world = new ServiceWorld();
    for (let attempt = 0; attempt < 10; attempt += 1) await world.rateLimits.record(43, world.now.getTime());
    expect((await send(world, await world.signIn())).status).toBe(202);
  });

  it("refuses an owner that GitHub does not know", async () => {
    const world = new ServiceWorld();
    world.directory = new MemoryGitHubDirectory();
    expect(errorCode(await send(world, await world.signIn()))).toBe("OWNER_ACCOUNT_NOT_FOUND");
  });

  it("refuses a repository that does not exist or belongs to another account", async () => {
    const missing = new ServiceWorld();
    missing.directory = new MemoryGitHubDirectory().addAccount(OWNER, { id: USER_ID, kind: "user" });
    expect(errorCode(await send(missing, await missing.signIn()))).toBe("REPOSITORY_NOT_FOUND");
    const foreign = new ServiceWorld();
    foreign.directory = new MemoryGitHubDirectory()
      .addAccount(OWNER, { id: USER_ID, kind: "user" })
      .addRepository(OWNER, "wire", { id: REPOSITORY_ID, ownerId: 42 });
    expect(errorCode(await send(foreign, await foreign.signIn()))).toBe("REPOSITORY_OWNER_MISMATCH");
  });

  it("answers 500 when the index on main is not valid", async () => {
    const world = new ServiceWorld();
    seed(world, { [`index/${FULL_NAME}`]: "not json\n" });
    const answer = await send(world, await world.signIn());
    expect(answer.status).toBe(500);
    expect(errorCode(answer)).toBe("INDEX_STATE_INVALID");
  });

  it("answers 502 when the pull request opens but auto-merge cannot be turned on", async () => {
    const world = new ServiceWorld();
    world.github.autoMergeFails = true;
    const answer = await send(world, await world.signIn());
    expect(answer.status).toBe(502);
    expect(errorCode(answer)).toBe("AUTO_MERGE_FAILED");
    expect((answer.body["error"] as { message: string }).message).toContain("/pull/7");
  });
});

describe("a malformed request", () => {
  const cases: [string, Record<string, unknown>, number, string][] = [
    ["no index line", { provenance: provenanceText("1.0.0") }, 400, "BAD_REQUEST"],
    ["an index line that is not JSON", { index_line: "nope", provenance: provenanceText("1.0.0") }, 422, "INDEX_LINE_INVALID"],
    ["two index lines", { index_line: `${indexLineText("1.0.0")}\n${indexLineText("1.0.1")}\n`, provenance: provenanceText("1.0.0") }, 400, "INDEX_LINE_INVALID"],
    ["an index line without a checksum", { index_line: indexLineText("1.0.0", { sha256: "abc" }), provenance: provenanceText("1.0.0") }, 422, "INDEX_LINE_INVALID"],
    ["a provenance that is not JSON", { index_line: indexLineText("1.0.0"), provenance: "x" }, 422, "PROVENANCE_INVALID"],
    ["a provenance without its newline", { index_line: indexLineText("1.0.0"), provenance: provenanceText("1.0.0").trimEnd() }, 422, "PROVENANCE_INVALID"],
    ["a provenance of another tag", { index_line: indexLineText("1.0.1"), provenance: provenanceText("1.0.0") }, 422, "PROVENANCE_TAG"],
  ];

  it.each(cases)("refuses %s", async (_name, body, status, code) => {
    const world = new ServiceWorld();
    const answer = await send(world, await world.signIn(), body);
    expect({ status: answer.status, code: errorCode(answer) }).toEqual({ status, code });
    expect(world.github.created).toEqual([]);
  });
});
