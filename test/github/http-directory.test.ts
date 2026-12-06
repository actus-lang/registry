import { describe, expect, it } from "vitest";
import { HttpGitHubDirectory } from "../../src/github/index.js";
import { FakeFetch, jsonResponse, type Responder } from "../fake-fetch.js";

function directory(respond: Responder, token: string | null = "t0ken"): { github: HttpGitHubDirectory; http: FakeFetch } {
  const http = new FakeFetch(respond);
  return { github: new HttpGitHubDirectory({ fetch: http.fetch, ...(token === null ? {} : { token }) }), http };
}

const notFound = () => jsonResponse({ message: "Not Found" }, 404);

describe("HttpGitHubDirectory accounts", () => {
  it("maps a User and an Organization", async () => {
    const { github } = directory((request) =>
      request.url.endsWith("/users/work") ? jsonResponse({ id: 7, type: "User" }) : jsonResponse({ id: 8, type: "Organization" }),
    );
    expect(await github.findAccount("work")).toEqual({ id: 7, kind: "user" });
    expect(await github.findAccount("team")).toEqual({ id: 8, kind: "organization" });
  });

  it("returns undefined for a missing account", async () => {
    expect(await directory(notFound).github.findAccount("nobody")).toBeUndefined();
  });

  it("sends the GitHub headers and the token", async () => {
    const { github, http } = directory(() => jsonResponse({ id: 7, type: "User" }));
    await github.findAccount("work");
    const request = http.requests[0]!;
    expect(request.url).toBe("https://api.github.com/users/work");
    expect(request.headers.get("accept")).toBe("application/vnd.github+json");
    expect(request.headers.get("x-github-api-version")).toBe("2022-11-28");
    expect(request.headers.get("authorization")).toBe("Bearer t0ken");
    expect(request.headers.get("user-agent")).toBe("actus-registry");
  });

  it("sends no Authorization header without a token", async () => {
    const { github, http } = directory(() => jsonResponse({ id: 7, type: "User" }), null);
    await github.findAccount("work");
    expect(http.requests[0]!.headers.has("authorization")).toBe(false);
  });

  it("throws with the status and a body excerpt on a rate limit", async () => {
    const { github } = directory(() => jsonResponse({ message: "API rate limit exceeded" }, 403));
    await expect(github.findAccount("work")).rejects.toThrow(/status 403.*rate limit exceeded/);
  });
});

describe("HttpGitHubDirectory repositories", () => {
  it("reads the repository id and the owner id", async () => {
    const { github, http } = directory(() => jsonResponse({ id: 555, owner: { id: 7 } }));
    expect(await github.findRepository("work", "wire")).toEqual({ id: 555, ownerId: 7 });
    expect(http.requests[0]!.url).toBe("https://api.github.com/repos/work/wire");
  });

  it("returns undefined for a missing repository", async () => {
    expect(await directory(notFound).github.findRepository("work", "gone")).toBeUndefined();
  });

  it("asks fetch to follow a rename redirect and answers with the final repository", async () => {
    // GitHub answers /repos/work/old with a 301 to /repositories/555; fetch follows it, so the
    // body seen here is the final one. The caller compares numeric ids, which survive the rename.
    const seen: (string | undefined)[] = [];
    const following: typeof fetch = (_input, init) => {
      seen.push(init?.redirect);
      return Promise.resolve(jsonResponse({ id: 555, owner: { id: 7 }, name: "wire" }));
    };
    const github = new HttpGitHubDirectory({ fetch: following });
    expect(await github.findRepository("work", "old")).toEqual({ id: 555, ownerId: 7 });
    expect(seen).toEqual(["follow"]);
  });
});

describe("HttpGitHubDirectory tags", () => {
  const SHA = "a".repeat(40);
  const TAG_OBJECT = "b".repeat(40);

  it("returns the commit of a lightweight tag and keeps slashes in the path", async () => {
    const { github, http } = directory(() => jsonResponse({ object: { type: "commit", sha: SHA } }));
    expect(await github.resolveTag("work", "wire", "libs/wire/v1.0.0")).toBe(SHA);
    expect(http.requests[0]!.url).toBe("https://api.github.com/repos/work/wire/git/ref/tags/libs/wire/v1.0.0");
  });

  it("peels an annotated tag to its commit", async () => {
    const { github, http } = directory((request) =>
      request.url.includes("/git/ref/tags/")
        ? jsonResponse({ object: { type: "tag", sha: TAG_OBJECT } })
        : jsonResponse({ object: { type: "commit", sha: SHA } }),
    );
    expect(await github.resolveTag("work", "wire", "v1.0.0")).toBe(SHA);
    expect(http.requests[1]!.url).toBe(`https://api.github.com/repos/work/wire/git/tags/${TAG_OBJECT}`);
  });

  it("returns undefined for a missing tag", async () => {
    expect(await directory(notFound).github.resolveTag("work", "wire", "v9.9.9")).toBeUndefined();
  });

  it("gives up on tags nested deeper than five levels", async () => {
    const { github } = directory(() => jsonResponse({ object: { type: "tag", sha: TAG_OBJECT } }));
    await expect(github.resolveTag("work", "wire", "v1.0.0")).rejects.toThrow("more than 5 levels");
  });

  it("refuses a tag that names a tree", async () => {
    const { github } = directory(() => jsonResponse({ object: { type: "tree", sha: SHA } }));
    await expect(github.resolveTag("work", "wire", "v1.0.0")).rejects.toThrow("not a commit");
  });
});
