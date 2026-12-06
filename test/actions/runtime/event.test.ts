import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readPullRequestAuthorId } from "../../../src/actions/runtime/index.js";
import { TemporaryRoot, writeTree } from "../disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

async function eventEnvironment(payload: string): Promise<Record<string, string>> {
  await writeTree(root.path, { "event.json": payload });
  return { GITHUB_EVENT_PATH: root.at("event.json") };
}

describe("readPullRequestAuthorId", () => {
  it("reads pull_request.user.id", async () => {
    const env = await eventEnvironment('{"pull_request":{"user":{"id":1234567,"login":"x"}},"sender":{"id":9}}');
    expect(await readPullRequestAuthorId(env)).toBe(1234567);
  });

  it("refuses a payload without a pull request", async () => {
    const env = await eventEnvironment('{"sender":{"id":9}}');
    await expect(readPullRequestAuthorId(env)).rejects.toThrow("no pull_request.user.id");
  });

  it("refuses an id that is not a positive integer", async () => {
    const env = await eventEnvironment('{"pull_request":{"user":{"id":"12"}}}');
    await expect(readPullRequestAuthorId(env)).rejects.toThrow("no pull_request.user.id");
  });

  it("refuses a run with no event file", async () => {
    await expect(readPullRequestAuthorId({})).rejects.toThrow("GITHUB_EVENT_PATH is not set");
  });
});
