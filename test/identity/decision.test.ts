import { describe, expect, it } from "vitest";
import { checkIdentity } from "../../src/identity/index.js";
import { MemoryGitHubDirectory } from "../../src/github/index.js";

const USER = { provider: "github", id: 100, kind: "user" } as const;
const ORGANIZATION = { provider: "github", id: 200, kind: "organization", publishers: [100, 101] } as const;

function directory(): MemoryGitHubDirectory {
  return new MemoryGitHubDirectory().addAccount("work", { id: 100, kind: "user" }).addAccount("team", { id: 200, kind: "organization" });
}

async function codes(input: Parameters<typeof checkIdentity>[0]): Promise<string[]> {
  return (await checkIdentity(input)).map((entry) => entry.code);
}

describe("identity of a user owner [O6] [O7]", () => {
  it("accepts the author whose id is the record id", async () => {
    expect(await codes({ owner: "work", record: USER, authorId: 100, github: directory() })).toEqual([]);
  });

  it("refuses another author", async () => {
    expect(await codes({ owner: "work", record: USER, authorId: 999, github: directory() })).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("refuses a renamed account whose record id differs from the lookup", async () => {
    const renamed = new MemoryGitHubDirectory().addAccount("work", { id: 555, kind: "user" });
    expect(await codes({ owner: "work", record: USER, authorId: 100, github: renamed })).toEqual(["ACCOUNT_ID_MISMATCH"]);
  });

  it("refuses an owner that GitHub does not know", async () => {
    expect(await codes({ owner: "work", record: USER, authorId: 100, github: new MemoryGitHubDirectory() })).toEqual(["ACCOUNT_NOT_FOUND"]);
  });

  it("refuses a record whose kind differs from GitHub", async () => {
    const asOrganization = { provider: "github", id: 100, kind: "organization" } as const;
    expect(await codes({ owner: "work", record: asOrganization, authorId: 100, github: directory() })).toEqual([
      "ACCOUNT_KIND_MISMATCH",
      "AUTHOR_NOT_ALLOWED",
    ]);
  });

  it("names the ids of a renamed account in the message", async () => {
    const renamed = new MemoryGitHubDirectory().addAccount("work", { id: 555, kind: "user" });
    const [first] = await checkIdentity({ owner: "work", record: USER, authorId: 100, github: renamed });
    expect(first?.message).toContain("555");
  });
});

describe("identity of an organization owner [O7]", () => {
  it("accepts an author listed as a publisher", async () => {
    expect(await codes({ owner: "team", record: ORGANIZATION, authorId: 101, github: directory() })).toEqual([]);
  });

  it("refuses an author who is not listed", async () => {
    expect(await codes({ owner: "team", record: ORGANIZATION, authorId: 102, github: directory() })).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("refuses everyone when the organization lists no publishers", async () => {
    const none = { provider: "github", id: 200, kind: "organization" } as const;
    expect(await codes({ owner: "team", record: none, authorId: 100, github: directory() })).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });

  it("does not let the organization account id itself publish", async () => {
    expect(await codes({ owner: "team", record: ORGANIZATION, authorId: 200, github: directory() })).toEqual(["AUTHOR_NOT_ALLOWED"]);
  });
});
