import { describe, expect, it } from "vitest";
import { MemoryGitHubDirectory } from "../../src/github/index.js";

describe("MemoryGitHubDirectory", () => {
  const directory = new MemoryGitHubDirectory()
    .addAccount("Work", { id: 1, kind: "user" })
    .addRepository("Work", "Wire", { id: 2, ownerId: 1 })
    .addTag("Work", "Wire", "v1.0.0", "c".repeat(40));

  it("finds an account regardless of case", async () => {
    expect(await directory.findAccount("work")).toEqual({ id: 1, kind: "user" });
  });

  it("finds a repository regardless of case", async () => {
    expect(await directory.findRepository("work", "wire")).toEqual({ id: 2, ownerId: 1 });
  });

  it("resolves a tag to its commit", async () => {
    expect(await directory.resolveTag("work", "wire", "v1.0.0")).toBe("c".repeat(40));
  });

  it("returns undefined for what does not exist", async () => {
    expect([await directory.findAccount("x"), await directory.findRepository("x", "y"), await directory.resolveTag("work", "wire", "v2")]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});
