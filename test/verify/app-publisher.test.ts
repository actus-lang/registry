import { describe, expect, it } from "vitest";
import { parsePublisherLine } from "../../src/identity/index.js";
import { MemoryGitHubDirectory } from "../../src/github/index.js";
import { FakeRebuilder, verifyPublication } from "../../src/verify/index.js";
import { formatAccountRecord } from "../../src/identity/index.js";
import {
  COMMIT, type Files, OWNER, PACKAGE, REPOSITORY_ID, USER_ID,
  firstPublication, githubFor, indexLineText, provenanceText, secondVersion, treeOf,
} from "../fixtures.js";

const APP = "actus-registry[bot]";

interface Options {
  readonly body?: string;
  readonly login?: string;
  readonly type?: string;
  readonly appLogin?: string;
  readonly authorId?: number;
  readonly github?: MemoryGitHubDirectory;
  readonly version?: string;
}

function rebuilder(version: string): FakeRebuilder {
  return new FakeRebuilder({ indexLine: indexLineText(version), provenance: provenanceText(version), archivePath: "/unused" });
}

async function verify(scenario: { base: Files; head: Files }, options: Options = {}) {
  const version = options.version ?? "1.0.0";
  const fake = rebuilder(version);
  const report = await verifyPublication({
    base: treeOf(scenario.base),
    head: treeOf(scenario.head),
    authorId: options.authorId ?? 99,
    author: { login: options.login ?? APP, type: options.type ?? "Bot", body: options.body ?? "" },
    registryAppLogin: options.appLogin ?? APP,
    github: options.github ?? githubFor(version),
    rebuilder: fake,
  });
  return { report, fake, codes: report.findings.map((entry) => entry.code) };
}

const organisation = (publishers: number[]): string => formatAccountRecord({ provider: "github", id: USER_ID, kind: "organization", publishers });

function organisationGitHub(): MemoryGitHubDirectory {
  return new MemoryGitHubDirectory()
    .addAccount(OWNER, { id: USER_ID, kind: "organization" })
    .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: USER_ID })
    .addTag(OWNER, PACKAGE, "v1.0.0", COMMIT);
}

/** REQ: ADR-0143 [P12] the Publisher line of a pull request by the registry App. */
describe("App pull request with a github: publisher", () => {
  it("passes when the publisher is the user owner, whatever the App's own id is", async () => {
    const { report, fake } = await verify(firstPublication(), { body: `Publication.\n\nPublisher: github:${USER_ID}` });
    expect(report.passed).toBe(true);
    expect(fake.calls).toHaveLength(1);
  });

  it("is refused when the publisher is another account, without a rebuild", async () => {
    const { codes, fake } = await verify(firstPublication(), { body: "Publisher: github:42" });
    expect(codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
    expect(fake.calls).toEqual([]);
  });

  it("passes for a publisher listed by an organisation, and refuses one that is not", async () => {
    const scenario = firstPublication();
    scenario.head["accounts/work"] = organisation([77]);
    expect((await verify(scenario, { body: "Publisher: github:77", github: organisationGitHub() })).codes).toEqual([]);
    expect((await verify(scenario, { body: "Publisher: github:78", github: organisationGitHub() })).codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });
});

describe("App pull request with a github-workflow: publisher", () => {
  it("passes when the repository is the binding of an existing package", async () => {
    const { report } = await verify(secondVersion(), { body: `x\nPublisher: github-workflow:${REPOSITORY_ID}`, version: "1.1.0" });
    expect(report.passed).toBe(true);
  });

  it("passes on a first publication when the repository is the one of the added source record", async () => {
    const { report } = await verify(firstPublication(), { body: `Publisher: github-workflow:${REPOSITORY_ID}` });
    expect(report.passed).toBe(true);
  });

  it("is refused when the repository is not the binding", async () => {
    const { codes, fake } = await verify(secondVersion(), { body: "Publisher: github-workflow:999", version: "1.1.0" });
    expect(codes).toEqual(["WORKFLOW_REPOSITORY_MISMATCH"]);
    expect(fake.calls).toEqual([]);
  });

  it("is refused on a first publication when the repository is not the added source record", async () => {
    const { codes } = await verify(firstPublication(), { body: "Publisher: github-workflow:999" });
    expect(codes).toEqual(["WORKFLOW_REPOSITORY_MISMATCH"]);
  });

  it("is refused when the bound repository does not belong to the owner account", async () => {
    const github = new MemoryGitHubDirectory()
      .addAccount(OWNER, { id: USER_ID, kind: "user" })
      .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: 42 })
      .addTag(OWNER, PACKAGE, "v1.0.0", COMMIT);
    const { codes } = await verify(firstPublication(), { body: `Publisher: github-workflow:${REPOSITORY_ID}`, github });
    expect(codes).toEqual(["REPOSITORY_OWNER_MISMATCH"]);
  });

  it("does not apply the publishers list of an organisation", async () => {
    const scenario = firstPublication();
    scenario.head["accounts/work"] = organisation([]);
    const { report } = await verify(scenario, { body: `Publisher: github-workflow:${REPOSITORY_ID}`, github: organisationGitHub() });
    expect(report.passed).toBe(true);
  });
});

describe("App pull request without a valid Publisher line", () => {
  it("is refused without a line", async () => {
    const { codes, fake } = await verify(firstPublication(), { body: "Publication of work/wire." });
    expect(codes).toEqual(["PUBLISHER_LINE_INVALID"]);
    expect(fake.calls).toEqual([]);
  });

  it("is refused with an empty body", async () => {
    expect((await verify(firstPublication(), { body: "" })).codes).toEqual(["PUBLISHER_LINE_INVALID"]);
  });

  it.each([
    "Publisher: github:abc",
    "Publisher: github:",
    "Publisher: github:0123",
    "Publisher: github:12 ",
    "Publisher:  github:12",
    "publisher: github:12",
    "Publisher: gitlab:12",
    "Publisher: github-workflow:-5",
    "Publisher: github:1234567\nThanks",
    "Publisher: github:1234567 extra",
    "Publisher: github:99999999999999999999",
  ])("is refused with the line %j", async (body) => {
    expect((await verify(firstPublication(), { body })).codes).toEqual(["PUBLISHER_LINE_INVALID"]);
  });
});

describe("a pull request that is not the App's", () => {
  it("is judged by its author and ignores a Publisher line in the body", async () => {
    const body = `Publisher: github:${USER_ID}`;
    const refused = await verify(firstPublication(), { login: "mallory", type: "User", body, authorId: 42 });
    expect(refused.codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
    const allowed = await verify(firstPublication(), { login: "someone", type: "User", body: "Publisher: github:42", authorId: USER_ID });
    expect(allowed.report.passed).toBe(true);
  });

  it("is judged by its author when the login is the App's but the type is User", async () => {
    const { codes } = await verify(firstPublication(), { type: "User", body: `Publisher: github:${USER_ID}`, authorId: 42 });
    expect(codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("is judged by its author when no App login is configured", async () => {
    for (const appLogin of ["", undefined]) {
      const { codes } = await verify(firstPublication(), { body: `Publisher: github:${USER_ID}`, authorId: 42, appLogin: appLogin ?? "" });
      expect(codes).toEqual(["AUTHOR_NOT_ALLOWED"]);
    }
  });
});

describe("parsePublisherLine", () => {
  it("reads only the last non-empty line, with blank lines and CRLF after it", () => {
    expect(parsePublisherLine("a\r\nPublisher: github:5\r\n\r\n  \n")).toEqual({ kind: "github", accountId: 5 });
    expect(parsePublisherLine("Publisher: github-workflow:9")).toEqual({ kind: "github-workflow", repositoryId: 9 });
    expect(parsePublisherLine("Publisher: github:5\nlater")).toBeUndefined();
  });
});
