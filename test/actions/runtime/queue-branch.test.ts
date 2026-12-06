import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pullRequestNumberOfQueueBranch, readQueuedPullRequestNumber } from "../../../src/actions/runtime/index.js";
import { TemporaryRoot, writeTree } from "../disk.js";

const SHA = "a".repeat(40);

describe("pullRequestNumberOfQueueBranch", () => {
  it.each([
    [`refs/heads/gh-readonly-queue/main/pr-12-${SHA}`, 12],
    [`refs/heads/gh-readonly-queue/release/1.x/pr-7-${SHA}`, 7],
  ])("accepts %s", (branch, number) => {
    expect(pullRequestNumberOfQueueBranch(branch)).toBe(number);
  });

  it.each([
    ["a plain branch", `refs/heads/feature/pr-1-${SHA}`],
    ["no base branch", `refs/heads/gh-readonly-queue/pr-1-${SHA}`],
    ["a short sha", "refs/heads/gh-readonly-queue/main/pr-1-abc123"],
    ["an upper case sha", `refs/heads/gh-readonly-queue/main/pr-1-${"A".repeat(40)}`],
    ["number zero", `refs/heads/gh-readonly-queue/main/pr-0-${SHA}`],
    ["a leading zero", `refs/heads/gh-readonly-queue/main/pr-012-${SHA}`],
    ["a trailing part", `refs/heads/gh-readonly-queue/main/pr-1-${SHA}-x`],
    ["no refs/heads prefix", `gh-readonly-queue/main/pr-1-${SHA}`],
    ["a second pull request", `refs/heads/gh-readonly-queue/main/pr-1-${SHA}/pr-2-${SHA}x`],
  ])("refuses %s", (_name, branch) => {
    expect(pullRequestNumberOfQueueBranch(branch)).toBeUndefined();
  });
});

describe("readQueuedPullRequestNumber", () => {
  const root = new TemporaryRoot();
  beforeEach(() => root.create());
  afterEach(() => root.remove());

  async function eventWith(payload: string): Promise<Record<string, string>> {
    await writeTree(root.path, { "event.json": payload });
    return { GITHUB_EVENT_PATH: root.at("event.json") };
  }

  it("reads the number from merge_group.head_ref", async () => {
    const env = await eventWith(JSON.stringify({ merge_group: { head_ref: `refs/heads/gh-readonly-queue/main/pr-31-${SHA}` } }));
    expect(await readQueuedPullRequestNumber(env)).toBe(31);
  });

  it("refuses a head_ref of another form and a payload without merge_group", async () => {
    await expect(readQueuedPullRequestNumber(await eventWith('{"merge_group":{"head_ref":"refs/heads/main"}}'))).rejects.toThrow("not the branch of one pull request");
    await expect(readQueuedPullRequestNumber(await eventWith('{"pull_request":{}}'))).rejects.toThrow("not the branch of one pull request");
  });
});
