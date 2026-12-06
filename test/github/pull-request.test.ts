import { describe, expect, it } from "vitest";
import { findPullRequestAuthorId } from "../../src/github/index.js";
import { FakeFetch, jsonResponse } from "../fake-fetch.js";

describe("findPullRequestAuthorId", () => {
  it("asks GET /repos/{repository}/pulls/{number} with the token and returns user.id", async () => {
    const fake = new FakeFetch(() => jsonResponse({ number: 12, user: { id: 1234567, login: "x" } }));
    expect(await findPullRequestAuthorId({ fetch: fake.fetch, token: "t0ken" }, "actus-lang/registry-index", 12)).toBe(1234567);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.url).toBe("https://api.github.com/repos/actus-lang/registry-index/pulls/12");
    expect(fake.requests[0]?.method).toBe("GET");
    expect(fake.requests[0]?.headers.get("authorization")).toBe("Bearer t0ken");
  });

  it("throws on a missing pull request", async () => {
    const fake = new FakeFetch(() => jsonResponse({ message: "Not Found" }, 404));
    await expect(findPullRequestAuthorId({ fetch: fake.fetch }, "a/b", 3)).rejects.toThrow("status 404");
  });

  it("throws when the answer is another pull request or has no author id", async () => {
    const other = new FakeFetch(() => jsonResponse({ number: 99, user: { id: 5 } }));
    await expect(findPullRequestAuthorId({ fetch: other.fetch }, "a/b", 3)).rejects.toThrow("unexpected answer");
    const none = new FakeFetch(() => jsonResponse({ number: 3, user: null }));
    await expect(findPullRequestAuthorId({ fetch: none.fetch }, "a/b", 3)).rejects.toThrow("unexpected answer");
  });
});
