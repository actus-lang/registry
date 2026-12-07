import { symlink } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyFromEnvironment } from "../../src/actions/verify/environment.js";
import { runVerifyAction } from "../../src/actions/verify/run.js";
import { FakeRebuilder } from "../../src/verify/index.js";
import { USER_ID, firstPublication, githubFor, indexLineText, provenanceText } from "../fixtures.js";
import { TemporaryRoot, writeTree } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

function faithful(): FakeRebuilder {
  return new FakeRebuilder({ indexLine: indexLineText("1.0.0"), provenance: provenanceText("1.0.0"), archivePath: "/unused" });
}

async function run(head: Record<string, string>, rebuilder: FakeRebuilder = faithful()) {
  const { base } = firstPublication();
  return runVerifyAction({
    baseDirectory: await writeTree(root.at("base"), base),
    headDirectory: await writeTree(root.at("head"), head),
    authorId: USER_ID,
    github: githubFor("1.0.0"),
    rebuilder,
  });
}

describe("runVerifyAction", () => {
  it("passes the first publication and says so in the summary", async () => {
    const result = await run(firstPublication().head);
    expect(result.passed).toBe(true);
    expect(result.summary).toBe("## Publication check passed for work/wire 1.0.0\n\nNo finding.\n");
    expect(result.outputs).toEqual({ passed: "true", kind: "publication" });
  });

  it("reports a changed workflow, which only the whole tree shows", async () => {
    const head = { ...firstPublication().head, ".github/workflows/verify.yml": "name: changed\n" };
    const result = await run(head);
    expect(result.passed).toBe(false);
    expect(result.lines).toEqual([expect.stringContaining("PATH_NOT_ALLOWED")]);
    expect(result.summary).toContain("| `PATH_NOT_ALLOWED` | .github/workflows/verify.yml |");
  });

  it("passes a maintenance change with one sentence and the output kind", async () => {
    const { base } = firstPublication();
    const result = await run({ ...base, "README.md": "changed\n" });
    expect(result.passed).toBe(true);
    expect(result.summary).toBe("## No publication: a maintenance change. A maintainer reviews it before the merge.\n");
    expect(result.outputs).toEqual({ passed: "true", kind: "maintenance" });
  });

  it("writes a table of findings and keeps text of the pull request on one escaped line", async () => {
    const result = await run(firstPublication().head, new FakeRebuilder(new Error("boom | <b>x</b>\nnext")));
    expect(result.passed).toBe(false);
    expect(result.summary).toContain("| Code | File | Finding |");
    expect(result.summary).toMatch(/\| `REBUILD_FAILED` \| {2}\| .*boom \\\| \\<b\\>x\\<\/b\\> next.* \|\n/);
  });

  it("refuses a head that holds a symbolic link", async () => {
    const head = firstPublication().head;
    await expect(
      (async () => {
        await writeTree(root.at("head"), head);
        await symlink("/etc/hostname", root.at("head", "docs-link"));
        return runVerifyAction({ baseDirectory: await writeTree(root.at("base"), firstPublication().base), headDirectory: root.at("head"), authorId: USER_ID, github: githubFor("1.0.0"), rebuilder: faithful() });
      })(),
    ).rejects.toThrow("docs-link is a symbolic link");
  });
});

describe("verifyFromEnvironment", () => {
  it("reads the inputs and the event and passes an empty pull request as maintenance without any network call", async () => {
    const files = firstPublication().base;
    await writeTree(root.at("event"), { "event.json": '{"pull_request":{"user":{"id":7}}}' });
    const env = {
      INPUT_BASE: await writeTree(root.at("base"), files),
      INPUT_HEAD: await writeTree(root.at("head"), files),
      INPUT_ACTUS: root.at("no-actus"),
      "INPUT_WORK-DIR": root.at("work"),
      "INPUT_GITHUB-TOKEN": "token",
      GITHUB_EVENT_PATH: root.at("event", "event.json"),
    };
    const result = await verifyFromEnvironment(env);
    expect(result.passed).toBe(true);
    expect(result.outputs).toEqual({ passed: "true", kind: "maintenance" });
    expect(result.lines).toEqual(["No publication: a maintenance change. A maintainer reviews it before the merge."]);
  });

  it("names the missing input", async () => {
    await expect(verifyFromEnvironment({})).rejects.toThrow('the input "base" is required');
  });

  it("fails when the run has no pull request event", async () => {
    const files = firstPublication().base;
    const env = { INPUT_BASE: await writeTree(root.at("base"), files), INPUT_HEAD: await writeTree(root.at("head"), files), INPUT_ACTUS: "/x" };
    await expect(verifyFromEnvironment(env)).rejects.toThrow("GITHUB_EVENT_PATH is not set");
  });
});
