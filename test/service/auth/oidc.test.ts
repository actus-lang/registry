import { generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { authenticate } from "../../../src/service/auth/index.js";
import { COMMIT, REPOSITORY_ID, USER_ID } from "../../fixtures.js";
import { AUDIENCE, NOW, ServiceWorld } from "../service-world.js";

async function outcome(world: ServiceWorld, token: string | undefined): Promise<unknown> {
  const headers: Record<string, string> = token === undefined ? {} : { authorization: `Bearer ${token}` };
  const request = new Request("https://registry.actus-lang.org/v1/publications", { method: "POST", headers });
  try {
    return await authenticate(request, AUDIENCE, world.dependencies());
  } catch (error) {
    const failure = error as { status: number; code: string };
    return { status: failure.status, code: failure.code };
  }
}

async function worldWithKeys(): Promise<ServiceWorld> {
  const world = new ServiceWorld();
  await world.publishKeys();
  return world;
}

const REFUSED = { status: 401, code: "OIDC_TOKEN_INVALID" };

describe("GitHub Actions tokens", () => {
  it("accepts a valid token and reads the claims the registry compares", async () => {
    const world = await worldWithKeys();
    expect(await outcome(world, await world.workflowToken())).toEqual({
      kind: "workflow",
      repositoryId: REPOSITORY_ID,
      repositoryOwnerId: USER_ID,
      sha: COMMIT,
      actorId: 99,
    });
  });

  it("refuses a token for another audience", async () => {
    const world = await worldWithKeys();
    expect(await outcome(world, await world.workflowToken({ aud: "somewhere.else" }))).toEqual(REFUSED);
  });

  it("refuses a token from another issuer", async () => {
    const world = await worldWithKeys();
    expect(await outcome(world, await world.workflowToken({ iss: "https://evil.example.com" }))).toEqual(REFUSED);
  });

  it("refuses an expired token", async () => {
    const world = await worldWithKeys();
    const expired = Math.floor(NOW.getTime() / 1000) - 10;
    expect(await outcome(world, await world.workflowToken({ exp: expired }))).toEqual(REFUSED);
  });

  it("refuses a token signed with a key GitHub does not publish", async () => {
    const world = await worldWithKeys();
    const { privateKey } = await generateKeyPair("RS256");
    expect(await outcome(world, await world.workflowToken({}, privateKey))).toEqual(REFUSED);
  });

  it("refuses a token without a numeric claim or a commit", async () => {
    const world = await worldWithKeys();
    expect(await outcome(world, await world.workflowToken({ repository_id: "abc" }))).toEqual(REFUSED);
    expect(await outcome(world, await world.workflowToken({ sha: "main" }))).toEqual(REFUSED);
  });

  it("keeps the keys: two tokens cost one request for the key set", async () => {
    const world = await worldWithKeys();
    await outcome(world, await world.workflowToken());
    await outcome(world, await world.workflowToken());
    expect(world.network.requests).toHaveLength(1);
  });

  it("fetches the key set again, once a minute at most, when a token names an unknown key", async () => {
    const world = new ServiceWorld();
    world.keySetBody = { keys: [] };
    const token = await world.workflowToken();
    expect(await outcome(world, token)).toEqual(REFUSED);
    expect(world.network.requests).toHaveLength(1);
    world.now = new Date(NOW.getTime() + 120_000);
    await world.publishKeys();
    const later = await world.workflowToken();
    expect(await outcome(world, later)).toMatchObject({ kind: "workflow" });
    expect(world.network.requests).toHaveLength(2);
  });

  it("answers 502 when the key set cannot be read", async () => {
    const world = new ServiceWorld();
    expect(await outcome(world, await world.workflowToken())).toEqual({ status: 502, code: "UPSTREAM_FAILED" });
  });
});

describe("other bearer tokens", () => {
  it.each([undefined, "plain", "a.b", "actus_x"])("refuses %s with 401", async (token) => {
    const outcomeOf = (await outcome(new ServiceWorld(), token)) as { status: number };
    expect(outcomeOf.status).toBe(401);
  });
});
