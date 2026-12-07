import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolvePullRequest } from "../../src/actions/verify/author.js";
import { runVerifyAction } from "../../src/actions/verify/run.js";
import { findPullRequestDetails } from "../../src/github/index.js";
import { FakeRebuilder } from "../../src/verify/index.js";
import { FakeFetch, jsonResponse } from "../fake-fetch.js";
import { USER_ID, firstPublication, githubFor, indexLineText, provenanceText } from "../fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const BODY = `Publication.\n\nPublisher: github:${USER_ID}`;
const QUEUE_EVENT = JSON.stringify({ merge_group: { head_ref: `refs/heads/gh-readonly-queue/main/pr-8-${"b".repeat(40)}` } });

async function environment(event: string, extra: Record<string, string>): Promise<Record<string, string>> {
  await writeTree(root.path, { "event.json": event });
  return { GITHUB_EVENT_PATH: root.at("event.json"), ...extra };
}

describe("the author of a pull request for the App rule", () => {
  it("is read from the pull_request event with login, type and body", async () => {
    const event = JSON.stringify({ pull_request: { user: { id: 9, login: "actus-registry[bot]", type: "Bot" }, body: BODY } });
    const env = await environment(event, { GITHUB_EVENT_NAME: "pull_request" });
    expect(await resolvePullRequest(env, fetch, undefined)).toEqual({ authorId: 9, login: "actus-registry[bot]", type: "Bot", body: BODY });
  });

  it("has an empty body when the event has none", async () => {
    const env = await environment('{"pull_request":{"user":{"id":9,"login":"x","type":"User"},"body":null}}', { GITHUB_EVENT_NAME: "pull_request" });
    expect((await resolvePullRequest(env, fetch, undefined)).body).toBe("");
  });

  it("is looked up for the pull request of the merge queue branch", async () => {
    const fake = new FakeFetch(() => jsonResponse({ number: 8, user: { id: 9, login: "actus-registry[bot]", type: "Bot" }, body: BODY }));
    const env = await environment(QUEUE_EVENT, { GITHUB_EVENT_NAME: "merge_group", GITHUB_REPOSITORY: "actus-lang/registry-index" });
    expect(await resolvePullRequest(env, fake.fetch, "tok")).toEqual({ authorId: 9, login: "actus-registry[bot]", type: "Bot", body: BODY });
    expect(fake.requests.map((request) => request.url)).toEqual(["https://api.github.com/repos/actus-lang/registry-index/pulls/8"]);
  });

  it("findPullRequestDetails refuses an answer for another pull request", async () => {
    const fake = new FakeFetch(() => jsonResponse({ number: 99, user: { id: 5 } }));
    await expect(findPullRequestDetails({ fetch: fake.fetch }, "a/b", 3)).rejects.toThrow("unexpected answer");
  });
});

describe("runVerifyAction with the registry App", () => {
  async function run(body: string, appLogin: string | undefined) {
    const { base, head } = firstPublication();
    const rebuilder = new FakeRebuilder({ indexLine: indexLineText("1.0.0"), provenance: provenanceText("1.0.0"), archivePath: "/unused" });
    return runVerifyAction({
      baseDirectory: await writeTree(root.at("base"), base),
      headDirectory: await writeTree(root.at("head"), head),
      authorId: 9,
      author: { login: "actus-registry[bot]", type: "Bot", body },
      ...(appLogin === undefined ? {} : { registryAppLogin: appLogin }),
      github: githubFor("1.0.0"),
      rebuilder,
    });
  }

  it("takes the publisher from the line and passes", async () => {
    expect((await run(BODY, "actus-registry[bot]")).passed).toBe(true);
  });

  it("reports PUBLISHER_LINE_INVALID in the summary", async () => {
    const result = await run("no line", "actus-registry[bot]");
    expect(result.passed).toBe(false);
    expect(result.summary).toContain("`PUBLISHER_LINE_INVALID`");
  });

  it("judges by the author when no App is configured", async () => {
    const result = await run(BODY, undefined);
    expect(result.lines).toEqual([expect.stringContaining("AUTHOR_NOT_ALLOWED")]);
  });
});
