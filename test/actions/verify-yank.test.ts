import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runVerifyAction } from "../../src/actions/verify/run.js";
import { FakeRebuilder } from "../../src/verify/index.js";
import { USER_ID, githubFor, yankPullRequest } from "../fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

async function run(scenario: ReturnType<typeof yankPullRequest>, authorId = USER_ID) {
  return runVerifyAction({
    baseDirectory: await writeTree(root.at("base"), scenario.base),
    headDirectory: await writeTree(root.at("head"), scenario.head),
    authorId,
    github: githubFor("1.0.0"),
    rebuilder: new FakeRebuilder(new Error("a yank builds nothing")),
  });
}

/** REQ ADR-0145 [Y3]: the verify action reports the kind `yank` as its output. */
describe("runVerifyAction: a yank", () => {
  it("passes with the output kind yank and a summary that says yank", async () => {
    const result = await run(yankPullRequest());
    expect(result.passed).toBe(true);
    expect(result.outputs).toEqual({ passed: "true", kind: "yank" });
    expect(result.summary).toBe("## Yank check passed for work/wire 1.0.0\n\nNo finding.\n");
  });

  it("fails for another account with a table of findings", async () => {
    const result = await run(yankPullRequest(), 42);
    expect(result.passed).toBe(false);
    expect(result.outputs).toEqual({ passed: "false", kind: "yank" });
    expect(result.summary).toContain("## Yank check failed for work/wire 1.0.0");
    expect(result.lines).toEqual([expect.stringContaining("AUTHOR_NOT_ALLOWED")]);
  });

  it("fails a yank that carries another change, naming no package", async () => {
    const scenario = yankPullRequest();
    scenario.head["README.md"] = "changed\n";
    const result = await run(scenario);
    expect(result.summary).toContain("## Yank check failed\n");
    expect(result.summary).toContain("`YANK_NOT_ALONE`");
  });
});
