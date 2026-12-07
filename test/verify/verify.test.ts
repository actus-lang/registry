import { describe, expect, it } from "vitest";
import { MemoryGitHubDirectory } from "../../src/github/index.js";
import { FakeRebuilder, verifyPublication } from "../../src/verify/index.js";
import {
  COMMIT, type Files, FULL_NAME, OTHER_COMMIT, OWNER, PACKAGE, REPOSITORY_ID, REPOSITORY_URL, USER_ID,
  firstPublication, githubFor, indexLineText, provenanceText, secondVersion, treeOf,
} from "../fixtures.js";

type Scenario = { base: Files; head: Files };

function faithfulRebuild(version: string, overrides: Record<string, unknown> = {}): FakeRebuilder {
  return new FakeRebuilder({ indexLine: indexLineText(version, overrides), provenance: provenanceText(version), archivePath: "/work/out/archive.tar" });
}

async function verify(scenario: Scenario, options: { authorId?: number; github?: MemoryGitHubDirectory; rebuilder?: FakeRebuilder; version?: string } = {}) {
  const version = options.version ?? "1.0.0";
  return verifyPublication({
    base: treeOf(scenario.base),
    head: treeOf(scenario.head),
    authorId: options.authorId ?? USER_ID,
    github: options.github ?? githubFor(version),
    rebuilder: options.rebuilder ?? faithfulRebuild(version),
  });
}

describe("verifyPublication: accepted", () => {
  it("passes the first publication of a user owner", async () => {
    const report = await verify(firstPublication());
    expect(report).toEqual({ kind: "publication", passed: true, findings: [], publication: { package: FULL_NAME, version: "1.0.0" } });
  });

  it("passes a second version of an existing package", async () => {
    const report = await verify(secondVersion(), { version: "1.1.0", rebuilder: faithfulRebuild("1.1.0") });
    expect(report.passed).toBe(true);
  });

  it("asks the rebuilder for the recorded commit, directory, package and version", async () => {
    const rebuilder = faithfulRebuild("1.0.0");
    await verify(firstPublication(), { rebuilder });
    expect(rebuilder.calls).toEqual([{ repository: REPOSITORY_URL, commit: COMMIT, directory: "", package: FULL_NAME, version: "1.0.0" }]);
  });

  it("passes an organization owner whose author is a listed publisher", async () => {
    const scenario = firstPublication();
    scenario.head["accounts/work"] = '{"id":1234567,"kind":"organization","provider":"github","publishers":[77]}\n';
    const github = new MemoryGitHubDirectory()
      .addAccount(OWNER, { id: USER_ID, kind: "organization" })
      .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: USER_ID })
      .addTag(OWNER, PACKAGE, "v1.0.0", COMMIT);
    expect((await verify(scenario, { authorId: 77, github })).passed).toBe(true);
  });
});

describe("verifyPublication: maintenance", () => {
  it("passes a workflow change without a lookup or a rebuild", async () => {
    const base = firstPublication().base;
    const rebuilder = new FakeRebuilder(new Error("must not run"));
    const report = await verify({ base, head: { ...base, ".github/workflows/verify.yml": "name: other\n" } }, { rebuilder, authorId: 1 });
    expect(report).toEqual({ kind: "maintenance", passed: true, findings: [] });
  });
});

describe("verifyPublication: rejected", () => {
  it("reports the tree findings and stops before any lookup or rebuild", async () => {
    const scenario = firstPublication();
    scenario.head["README.md"] = "x\n";
    const rebuilder = faithfulRebuild("1.0.0");
    const report = await verify(scenario, { rebuilder });
    expect(report.findings.map((entry) => entry.code)).toEqual(["PATH_NOT_ALLOWED"]);
    expect(rebuilder.calls).toEqual([]);
  });

  it("refuses an author who is not allowed and does not rebuild", async () => {
    const rebuilder = faithfulRebuild("1.0.0");
    const report = await verify(firstPublication(), { authorId: 42, rebuilder });
    expect(report.findings.map((entry) => entry.code)).toEqual(["AUTHOR_NOT_ALLOWED"]);
    expect(rebuilder.calls).toEqual([]);
  });

  it("refuses a renamed account whose record id differs from the lookup", async () => {
    const github = githubFor("1.0.0").addAccount(OWNER, { id: 1, kind: "user" });
    const report = await verify(firstPublication(), { github });
    expect(report.findings.map((entry) => entry.code)).toEqual(["ACCOUNT_ID_MISMATCH"]);
  });

  it("refuses a repository of another owner", async () => {
    const github = githubFor("1.0.0").addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: 5 });
    const report = await verify(firstPublication(), { github });
    expect(report.findings.map((entry) => entry.code)).toEqual(["REPOSITORY_OWNER_MISMATCH"]);
  });

  it("refuses a source binding that differs from the repository", async () => {
    const github = githubFor("1.0.0").addRepository(OWNER, PACKAGE, { id: 9999, ownerId: USER_ID });
    const report = await verify(firstPublication(), { github });
    expect(report.findings.map((entry) => entry.code)).toEqual(["SOURCE_BINDING_MISMATCH"]);
  });

  it("refuses a moved tag and does not rebuild", async () => {
    const rebuilder = faithfulRebuild("1.0.0");
    const github = githubFor("1.0.0").addTag(OWNER, PACKAGE, "v1.0.0", OTHER_COMMIT);
    const report = await verify(firstPublication(), { github, rebuilder });
    expect(report.findings.map((entry) => entry.code)).toEqual(["TAG_MOVED"]);
    expect(rebuilder.calls).toEqual([]);
  });

  it("reports identity findings before source findings", async () => {
    const github = githubFor("1.0.0").addTag(OWNER, PACKAGE, "v1.0.0", OTHER_COMMIT);
    const report = await verify(firstPublication(), { authorId: 42, github });
    expect(report.findings.map((entry) => entry.code)).toEqual(["AUTHOR_NOT_ALLOWED", "TAG_MOVED"]);
  });
});

describe("verifyPublication: rebuild", () => {
  it("names the field and the expected value when the checksum differs", async () => {
    const other = `sha256:${"9".repeat(64)}`;
    const report = await verify(firstPublication(), { rebuilder: faithfulRebuild("1.0.0", { sha256: other }) });
    expect(report.passed).toBe(false);
    expect(report.findings).toHaveLength(1);
    expect(report.findings[0]).toMatchObject({ code: "REBUILD_MISMATCH", field: "sha256", expected: JSON.stringify(other) });
  });

  it("names every field that differs", async () => {
    const report = await verify(firstPublication(), { rebuilder: faithfulRebuild("1.0.0", { compiler: "0.5.0", runtime: "std" }) });
    expect(report.findings.map((entry) => entry.field)).toEqual(["compiler", "runtime"]);
  });

  it("names a provenance field that differs", async () => {
    const rebuilder = new FakeRebuilder({
      indexLine: indexLineText("1.0.0"),
      provenance: provenanceText("1.0.0", "libs/wire").replace('"libs/wire/v1.0.0"', '"v1.0.0"'),
      archivePath: "/work/out/archive.tar",
    });
    const report = await verify(firstPublication(), { rebuilder });
    expect(report.findings.map((entry) => entry.field)).toEqual(["provenance.directory"]);
  });

  it("reports a rebuild that fails as a finding with the reason", async () => {
    const report = await verify(firstPublication(), { rebuilder: new FakeRebuilder(new Error("gate check --strict failed")) });
    expect(report.findings[0]).toMatchObject({ code: "REBUILD_FAILED" });
    expect(report.findings[0]?.message).toContain("gate check --strict failed");
  });

  it("is deterministic: the same input gives the same report", async () => {
    const rebuilder = faithfulRebuild("1.0.0", { runtime: "std", compiler: "0.9.0" });
    expect(await verify(firstPublication(), { rebuilder })).toEqual(await verify(firstPublication(), { rebuilder }));
  });
});
