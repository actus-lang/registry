import { describe, expect, it } from "vitest";
import { MemoryGitHubDirectory } from "../../src/github/index.js";
import { FakeRebuilder, verifyPublication } from "../../src/verify/index.js";
import { type Files, FULL_NAME, OWNER, USER_ID, githubFor, treeOf, yankPullRequest } from "../fixtures.js";

const APP = "actus-registry[bot]";

interface Options {
  readonly authorId?: number;
  readonly app?: string;
  readonly github?: MemoryGitHubDirectory;
}

/** Verifies a yank; `app` is the body of a pull request of the registry App, else the author is a person. */
async function verify(scenario: { base: Files; head: Files }, options: Options = {}) {
  const fake = new FakeRebuilder(new Error("a yank builds nothing"));
  const report = await verifyPublication({
    base: treeOf(scenario.base),
    head: treeOf(scenario.head),
    authorId: options.authorId ?? USER_ID,
    ...(options.app === undefined ? {} : { author: { login: APP, type: "Bot", body: options.app }, registryAppLogin: APP }),
    github: options.github ?? githubFor("1.0.0"),
    rebuilder: fake,
  });
  return { report, fake, codes: report.findings.map((entry) => entry.code) };
}

/** REQ ADR-0145 [Y3]: a yank passes for the owner account and builds nothing. */
describe("verifyPublication: yank", () => {
  it("passes when the author is the owner account, and runs no rebuild", async () => {
    const { report, fake } = await verify(yankPullRequest());
    expect(report).toEqual({ kind: "yank", passed: true, findings: [], publication: { package: FULL_NAME, version: "1.0.0" } });
    expect(fake.calls).toEqual([]);
  });

  it("passes the taking back of a yank by the owner account", async () => {
    const scenario = yankPullRequest(false);
    scenario.base[`index/${FULL_NAME}`] = scenario.base[`index/${FULL_NAME}`]?.replace('"yanked":false', '"yanked":true') ?? "";
    expect((await verify(scenario)).report).toMatchObject({ kind: "yank", passed: true });
  });

  it("refuses an author who is not the owner account", async () => {
    const { codes, report } = await verify(yankPullRequest(), { authorId: 42 });
    expect(codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
    expect(report.kind).toBe("yank");
  });

  it("passes a publisher the organisation lists and refuses one it does not list", async () => {
    const scenario = yankPullRequest();
    const record = '{"id":1234567,"kind":"organization","provider":"github","publishers":[77]}\n';
    scenario.base["accounts/work"] = record;
    scenario.head["accounts/work"] = record;
    const github = new MemoryGitHubDirectory().addAccount(OWNER, { id: 1234567, kind: "organization" });
    expect((await verify(scenario, { authorId: 77, github })).report.passed).toBe(true);
    expect((await verify(scenario, { authorId: 78, github })).codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("refuses when the name now belongs to another account", async () => {
    const github = new MemoryGitHubDirectory().addAccount(OWNER, { id: 999, kind: "user" });
    expect((await verify(yankPullRequest(), { github })).codes).toEqual(["ACCOUNT_ID_MISMATCH"]);
  });

  it("refuses a change of yanked together with anything else, with no network lookup needed", async () => {
    const scenario = yankPullRequest();
    scenario.head["README.md"] = "changed\n";
    const { report } = await verify(scenario);
    expect(report.passed).toBe(false);
    expect(report.findings.map((entry) => entry.code)).toEqual(["YANK_NOT_ALONE"]);
    expect(report.kind).toBe("yank");
  });

  it("takes the publisher of a pull request of the App from its Publisher line", async () => {
    expect((await verify(yankPullRequest(), { authorId: 99, app: `Yank.\n\nPublisher: github:${USER_ID}` })).report.passed).toBe(true);
    expect((await verify(yankPullRequest(), { authorId: USER_ID, app: "Publisher: github:42" })).codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("refuses a pull request of the App without a Publisher line", async () => {
    expect((await verify(yankPullRequest(), { app: "a yank" })).codes).toEqual(["PUBLISHER_LINE_INVALID"]);
  });

  it("refuses a workflow publisher: a workflow cannot yank", async () => {
    expect((await verify(yankPullRequest(), { app: "Publisher: github-workflow:555" })).codes).toEqual(["YANK_NOT_A_PERSON"]);
  });
});
