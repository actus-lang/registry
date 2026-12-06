import { describe, expect, it } from "vitest";
import { MemoryGitHubDirectory } from "../../src/github/index.js";
import { type SourceInput, checkSource } from "../../src/source/index.js";
import { COMMIT, OTHER_COMMIT, PACKAGE, OWNER, REPOSITORY_ID, REPOSITORY_URL, USER_ID, githubFor } from "../fixtures.js";

const base: Omit<SourceInput, "github"> = {
  owner: OWNER,
  packageName: PACKAGE,
  version: "1.0.0",
  account: { provider: "github", id: USER_ID, kind: "user" },
  binding: { provider: "github", repositoryId: REPOSITORY_ID },
  provenance: { commit: COMMIT, directory: "", repository: REPOSITORY_URL, tag: "v1.0.0" },
};

async function codes(github: MemoryGitHubDirectory, overrides: Partial<Omit<SourceInput, "github">> = {}): Promise<string[]> {
  return (await checkSource({ ...base, ...overrides, github })).map((entry) => entry.code);
}

describe("source of a package [O8] [O9]", () => {
  it("accepts a repository of the owner, bound, with a tag at the recorded commit", async () => {
    expect(await codes(githubFor("1.0.0"))).toEqual([]);
  });

  it("refuses a repository of another owner", async () => {
    const other = new MemoryGitHubDirectory()
      .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: 42 })
      .addTag(OWNER, PACKAGE, "v1.0.0", COMMIT);
    expect(await codes(other)).toEqual(["REPOSITORY_OWNER_MISMATCH"]);
  });

  it("refuses a repository that GitHub does not have", async () => {
    expect(await codes(new MemoryGitHubDirectory())).toEqual(["REPOSITORY_NOT_FOUND", "TAG_NOT_FOUND"]);
  });

  it("refuses a binding that names another repository id", async () => {
    const moved = { ...base.binding, repositoryId: 999 };
    expect(await codes(githubFor("1.0.0"), { binding: moved })).toEqual(["SOURCE_BINDING_MISMATCH"]);
  });

  it("refuses a repository that was deleted and recreated under the same name", async () => {
    const recreated = new MemoryGitHubDirectory()
      .addRepository(OWNER, PACKAGE, { id: 777, ownerId: USER_ID })
      .addTag(OWNER, PACKAGE, "v1.0.0", COMMIT);
    expect(await codes(recreated)).toEqual(["SOURCE_BINDING_MISMATCH"]);
  });

  it("refuses a tag that names another commit (a moved tag)", async () => {
    const moved = new MemoryGitHubDirectory()
      .addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: USER_ID })
      .addTag(OWNER, PACKAGE, "v1.0.0", OTHER_COMMIT);
    expect(await codes(moved)).toEqual(["TAG_MOVED"]);
  });

  it("refuses a tag that does not exist", async () => {
    const untagged = new MemoryGitHubDirectory().addRepository(OWNER, PACKAGE, { id: REPOSITORY_ID, ownerId: USER_ID });
    expect(await codes(untagged)).toEqual(["TAG_NOT_FOUND"]);
  });

  it("looks the repository up by the account in the provenance URL", async () => {
    const elsewhere = { ...base.provenance, repository: "https://github.com/other/wire" };
    expect(await codes(githubFor("1.0.0"), { provenance: elsewhere })).toEqual(["REPOSITORY_NOT_FOUND", "TAG_NOT_FOUND"]);
  });
});
