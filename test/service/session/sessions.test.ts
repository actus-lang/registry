import { describe, expect, it } from "vitest";
import { hashRegistryToken } from "../../../src/service/session/index.js";
import { jsonResponse } from "../../fake-fetch.js";
import { USER_ID } from "../../fixtures.js";
import { DAY_MS, NOW, ServiceWorld } from "../service-world.js";

const GITHUB_TOKEN = "ghu_device_flow_token";

function githubAnswers(world: ServiceWorld, user: Record<string, unknown> | number): void {
  world.answer = (request) => {
    if (request.url !== "https://api.github.com/user") return new Response("no", { status: 404 });
    if (typeof user === "number") return new Response("bad credentials", { status: user });
    return request.headers.get("authorization") === `Bearer ${GITHUB_TOKEN}` ? jsonResponse(user) : new Response("no", { status: 401 });
  };
}

async function signedIn(world: ServiceWorld): Promise<{ token: string; expires_at: string }> {
  githubAnswers(world, { id: USER_ID, login: "work", type: "User" });
  const response = await world.call("POST", "/v1/sessions", { body: { github_token: GITHUB_TOKEN } });
  expect(response.status).toBe(201);
  return (await response.json()) as { token: string; expires_at: string };
}

describe("POST /v1/sessions", () => {
  it("answers a registry token with the account and an expiry 90 days away", async () => {
    const world = new ServiceWorld();
    githubAnswers(world, { id: USER_ID, login: "work", type: "User" });
    const response = await world.call("POST", "/v1/sessions", { body: { github_token: GITHUB_TOKEN } });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { token: string; account: unknown; expires_at: string };
    expect(body.account).toEqual({ id: USER_ID, login: "work" });
    expect(body.token).toMatch(/^actus_[A-Za-z0-9_-]{43}$/);
    expect(body.expires_at).toBe(new Date(NOW.getTime() + 90 * DAY_MS).toISOString());
  });

  it("stores only the SHA-256 of the token and never the GitHub token", async () => {
    const world = new ServiceWorld();
    const { token } = await signedIn(world);
    const hash = await hashRegistryToken(token);
    expect(world.sessions.hashes()).toEqual([hash]);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await world.sessions.find(hash)).toEqual({ accountId: USER_ID, createdAt: NOW.getTime(), expiresAt: NOW.getTime() + 90 * DAY_MS });
    expect(JSON.stringify([world.logs, world.sessions.hashes()])).not.toContain(GITHUB_TOKEN);
    expect(JSON.stringify(world.logs)).not.toContain(token);
  });

  it("sends the GitHub token to GitHub only, in one call", async () => {
    const world = new ServiceWorld();
    await signedIn(world);
    expect(world.network.requests.map((request) => request.url)).toEqual(["https://api.github.com/user"]);
  });

  it("answers 401 when GitHub does not accept the token", async () => {
    const world = new ServiceWorld();
    githubAnswers(world, 401);
    const response = await world.call("POST", "/v1/sessions", { body: { github_token: "ghu_bad" } });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("GITHUB_TOKEN_REJECTED");
    expect(world.sessions.hashes()).toEqual([]);
  });

  it("answers 502 when GitHub fails", async () => {
    const world = new ServiceWorld();
    githubAnswers(world, 500);
    const response = await world.call("POST", "/v1/sessions", { body: { github_token: GITHUB_TOKEN } });
    expect(response.status).toBe(502);
  });

  it("refuses an account that is not a user", async () => {
    const world = new ServiceWorld();
    githubAnswers(world, { id: 5, login: "bot", type: "Bot" });
    const response = await world.call("POST", "/v1/sessions", { body: { github_token: GITHUB_TOKEN } });
    expect(response.status).toBe(403);
  });

  it("answers 400 without a github_token", async () => {
    const response = await new ServiceWorld().call("POST", "/v1/sessions", { body: {} });
    expect(response.status).toBe(400);
  });
});

describe("DELETE /v1/sessions", () => {
  it("revokes the token, which is then unknown", async () => {
    const world = new ServiceWorld();
    const { token } = await signedIn(world);
    const revoked = await world.call("DELETE", "/v1/sessions", { token });
    expect(revoked.status).toBe(200);
    expect(world.sessions.hashes()).toEqual([]);
    const again = await world.call("DELETE", "/v1/sessions", { token });
    expect(again.status).toBe(401);
    const publish = await world.call("POST", "/v1/publications", { token, body: {} });
    expect(publish.status).toBe(401);
  });

  it("answers 401 for an unknown token and without a token", async () => {
    const world = new ServiceWorld();
    expect((await world.call("DELETE", "/v1/sessions", { token: "actus_unknown" })).status).toBe(401);
    expect((await world.call("DELETE", "/v1/sessions")).status).toBe(401);
    expect((await world.call("DELETE", "/v1/sessions", { token: "not-a-registry-token" })).status).toBe(401);
  });
});

describe("a registry token that has expired", () => {
  it("is answered 401 SESSION_EXPIRED", async () => {
    const world = new ServiceWorld();
    const { token } = await signedIn(world);
    world.now = new Date(NOW.getTime() + 91 * DAY_MS);
    const response = await world.call("POST", "/v1/publications", { token, body: {} });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("SESSION_EXPIRED");
  });
});
