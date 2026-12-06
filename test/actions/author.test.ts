import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resolveAuthorId } from "../../src/actions/verify/author.js";
import { FakeFetch, jsonResponse } from "../fake-fetch.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const QUEUE_EVENT = JSON.stringify({ merge_group: { head_ref: `refs/heads/gh-readonly-queue/main/pr-8-${"b".repeat(40)}` } });

async function environment(event: string, extra: Record<string, string>): Promise<Record<string, string>> {
  await writeTree(root.path, { "event.json": event });
  return { GITHUB_EVENT_PATH: root.at("event.json"), ...extra };
}

describe("resolveAuthorId", () => {
  it("on pull_request reads the event and makes no call", async () => {
    const fake = new FakeFetch(() => jsonResponse({}, 500));
    const env = await environment('{"pull_request":{"user":{"id":42}}}', { GITHUB_EVENT_NAME: "pull_request" });
    expect(await resolveAuthorId(env, fake.fetch, undefined)).toBe(42);
    expect(fake.requests).toEqual([]);
  });

  it("on merge_group takes the number of the queue branch and asks the API for the author", async () => {
    const fake = new FakeFetch(() => jsonResponse({ number: 8, user: { id: 777 } }));
    const env = await environment(QUEUE_EVENT, { GITHUB_EVENT_NAME: "merge_group", GITHUB_REPOSITORY: "actus-lang/registry-index" });
    expect(await resolveAuthorId(env, fake.fetch, "tok")).toBe(777);
    expect(fake.requests.map((request) => request.url)).toEqual(["https://api.github.com/repos/actus-lang/registry-index/pulls/8"]);
  });

  it("on merge_group refuses another branch form before any call", async () => {
    const fake = new FakeFetch(() => jsonResponse({}, 500));
    const env = await environment('{"merge_group":{"head_ref":"refs/heads/evil"}}', { GITHUB_EVENT_NAME: "merge_group", GITHUB_REPOSITORY: "a/b" });
    await expect(resolveAuthorId(env, fake.fetch, undefined)).rejects.toThrow("not the branch of one pull request");
    expect(fake.requests).toEqual([]);
  });

  it("on merge_group needs GITHUB_REPOSITORY as owner/name", async () => {
    for (const repository of ["../x", "a/..", "a/b/c", ""]) {
      const env = await environment(QUEUE_EVENT, { GITHUB_EVENT_NAME: "merge_group", GITHUB_REPOSITORY: repository });
      await expect(resolveAuthorId(env, fetch, undefined), repository).rejects.toThrow("GITHUB_REPOSITORY");
    }
  });
});
