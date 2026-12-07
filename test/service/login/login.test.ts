import { describe, expect, it } from "vitest";
import type { Env } from "../../../src/service/env.js";
import { handleRequest } from "../../../src/service/router.js";
import { ENV, ServiceWorld } from "../service-world.js";

const CLIENT_ID = "Iv23liTestClientId";

async function call(method: string, env: Env): Promise<Response> {
  const request = new Request("https://registry.actus-lang.org/v1/login", { method });
  return handleRequest(request, env, new ServiceWorld().dependencies());
}

describe("GET /v1/login", () => {
  it("answers 200 with the client id and needs no authentication", async () => {
    const response = await call("GET", { ...ENV, GITHUB_CLIENT_ID: CLIENT_ID });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ github_client_id: CLIENT_ID });
  });

  it("answers 503 LOGIN_NOT_CONFIGURED when the variable is missing", async () => {
    const response = await call("GET", ENV);
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("LOGIN_NOT_CONFIGURED");
  });

  it("answers 503 LOGIN_NOT_CONFIGURED when the variable is empty", async () => {
    const response = await call("GET", { ...ENV, GITHUB_CLIENT_ID: "" });
    expect(response.status).toBe(503);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("LOGIN_NOT_CONFIGURED");
  });

  it("answers 405 for POST and names GET as allowed", async () => {
    const response = await call("POST", { ...ENV, GITHUB_CLIENT_ID: CLIENT_ID });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });
});
