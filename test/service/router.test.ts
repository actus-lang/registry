import { describe, expect, it } from "vitest";
import { handleRequest } from "../../src/service/router.js";
import { indexLineText, provenanceText } from "../fixtures.js";
import { ENV, ServiceWorld } from "./service-world.js";

async function errorOf(response: Response): Promise<{ code: string; message: string }> {
  const body = (await response.json()) as { error: { code: string; message: string } };
  return body.error;
}

describe("router", () => {
  it("answers 404 with a JSON error for an unknown path", async () => {
    const response = await new ServiceWorld().call("GET", "/v2/anything");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect((await errorOf(response)).code).toBe("NOT_FOUND");
  });

  it.each([
    ["GET", "/v1/sessions", "POST, DELETE"],
    ["PUT", "/v1/sessions", "POST, DELETE"],
    ["GET", "/v1/publications", "POST"],
    ["POST", "/v1/publications/7", "GET"],
  ])("answers 405 for %s %s and names the allowed methods", async (method, path, allowed) => {
    const response = await new ServiceWorld().call(method, path);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe(allowed);
    expect((await errorOf(response)).code).toBe("METHOD_NOT_ALLOWED");
  });

  it("answers 413 when content-length declares a body above the limit", async () => {
    const world = new ServiceWorld();
    const request = new Request("https://registry.actus-lang.org/v1/sessions", {
      method: "POST",
      headers: { "content-length": "70000" },
      body: "{}",
    });
    const response = await handleRequest(request, ENV, world.dependencies());
    expect(response.status).toBe(413);
    expect((await errorOf(response)).code).toBe("BODY_TOO_LARGE");
  });

  it("answers 413 when the streamed body grows above the limit", async () => {
    const world = new ServiceWorld();
    const response = await world.call("POST", "/v1/sessions", { rawBody: `{"github_token":"${"x".repeat(70_000)}"}` });
    expect(response.status).toBe(413);
    expect((await errorOf(response)).code).toBe("BODY_TOO_LARGE");
  });

  it.each([
    ["not json", "{"],
    ["a list", "[]"],
    ["a string", '"text"'],
  ])("answers 400 for a body that is %s", async (_name, rawBody) => {
    const response = await new ServiceWorld().call("POST", "/v1/sessions", { rawBody });
    expect(response.status).toBe(400);
    expect((await errorOf(response)).code).toBe("BAD_REQUEST");
  });

  it("answers an unexpected failure with a plain 500 that does not leak the cause", async () => {
    const world = new ServiceWorld();
    const token = await world.signIn();
    world.github.readFile = () => Promise.reject(new Error("secret detail ghs_token"));
    const body = { index_line: indexLineText("1.0.0"), provenance: provenanceText("1.0.0") };
    const response = await world.call("POST", "/v1/publications", { token, body });
    expect(response.status).toBe(500);
    const error = await errorOf(response);
    expect(error.code).toBe("INTERNAL");
    expect(error.message).not.toContain("ghs_token");
  });

  it("writes one log line per request with the outcome and no token", async () => {
    const world = new ServiceWorld();
    const token = await world.signIn();
    await world.call("POST", "/v1/publications", { token, body: { index_line: "x", provenance: "y" } });
    await world.call("GET", "/nothing");
    expect(world.logs).toHaveLength(2);
    expect(world.logs[0]).toMatchObject({ method: "POST", path: "/v1/publications", status: 422, outcome: "INDEX_LINE_INVALID", accountId: 1234567 });
    expect(world.logs[1]).toMatchObject({ path: "/nothing", status: 404, outcome: "NOT_FOUND" });
    expect(JSON.stringify(world.logs)).not.toContain(token);
  });
});
