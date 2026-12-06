import { describe, expect, it } from "vitest";
import { classifyPath, diffTrees, treeOf } from "../../src/publication/index.js";

describe("classifyPath", () => {
  it.each([
    ["index/work/wire", { kind: "index", owner: "work", packageName: "wire" }],
    ["owners/work", { kind: "owners", owner: "work" }],
    ["accounts/work", { kind: "accounts", owner: "work" }],
    ["sources/work/wire", { kind: "sources", owner: "work", packageName: "wire" }],
    ["provenance/work/wire/1.0.0-rc.1.json", { kind: "provenance", owner: "work", packageName: "wire", version: "1.0.0-rc.1" }],
  ])("reads %s", (path, expected) => {
    expect(classifyPath(path)).toEqual({ kind: "registry", path: expected });
  });

  it.each(["config.json", "README.md", ".github/workflows/a.yml", "archives/a/b/1.tar", "index"])("puts %s outside", (path) => {
    expect(classifyPath(path)).toEqual({ kind: "outside" });
  });

  it.each([
    "index/work",
    "index/work/wire/extra",
    "index/Work/wire",
    "owners/work/wire",
    "provenance/work/wire/1.0.0",
    "provenance/work/wire/latest.json",
  ])("finds %s malformed", (path) => {
    expect(classifyPath(path).kind).toBe("malformed");
  });
});

describe("diffTrees", () => {
  it("lists added, modified and deleted paths, sorted", () => {
    const base = treeOf({ keep: "1", change: "1", gone_b: "1", gone_a: "1" });
    const head = treeOf({ keep: "1", change: "2", new_b: "1", new_a: "1" });
    expect(diffTrees(base, head)).toEqual({ added: ["new_a", "new_b"], modified: ["change"], deleted: ["gone_a", "gone_b"] });
  });

  it("finds no change between equal trees", () => {
    expect(diffTrees(treeOf({ a: "1" }), treeOf({ a: "1" }))).toEqual({ added: [], modified: [], deleted: [] });
  });
});
