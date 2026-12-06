import { mkdir, symlink, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readCheckout } from "../../../src/actions/runtime/index.js";
import { decodeUtf8 } from "../../../src/bytes/index.js";
import { TemporaryRoot, writeTree } from "../disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const FILES = {
  "config.json": "{}\n",
  "stores.json": "{}\n",
  "index/work/wire": "line\n",
  "owners/work": "wire\n",
  "accounts/work": "a\n",
  "sources/work/wire": "s\n",
  "provenance/work/wire/1.0.0.json": "p\n",
  "README.md": "readme\n",
  ".github/workflows/verify.yml": "name: verify\n",
  ".git/HEAD": "ref\n",
  "docs/notes.md": "notes\n",
};

describe("readCheckout", () => {
  it("reads only the registry files in the registry scope", async () => {
    await writeTree(root.path, FILES);
    const tree = await readCheckout(root.path);
    expect([...tree.keys()]).toEqual(["config.json", "stores.json", "index/work/wire", "owners/work", "accounts/work", "sources/work/wire", "provenance/work/wire/1.0.0.json"]);
    expect(decodeUtf8(tree.get("owners/work") ?? new Uint8Array())).toBe("wire\n");
  });

  it("reads every file but .git in the everything scope, so a changed workflow is seen", async () => {
    await writeTree(root.path, FILES);
    const paths = [...(await readCheckout(root.path, "everything")).keys()];
    expect(paths).toContain(".github/workflows/verify.yml");
    expect(paths).toContain("README.md");
    expect(paths.some((path) => path.startsWith(".git/"))).toBe(false);
  });

  it("accepts a checkout that lacks some registry files", async () => {
    await writeTree(root.path, { "config.json": "{}\n" });
    expect([...(await readCheckout(root.path)).keys()]).toEqual(["config.json"]);
  });

  it("refuses a symbolic link inside a registry directory", async () => {
    await writeTree(root.path, { "index/work/real": "x\n" });
    await symlink("real", root.at("index", "work", "wire"));
    await expect(readCheckout(root.path)).rejects.toThrow("index/work/wire is a symbolic link");
  });

  it("refuses a registry directory that is a symbolic link", async () => {
    await writeTree(root.at("elsewhere"), { "work": "wire\n" });
    await symlink(root.at("elsewhere"), root.at("owners"));
    await expect(readCheckout(root.path)).rejects.toThrow("owners is a symbolic link");
  });

  it("refuses a symbolic link outside the registry files in the everything scope", async () => {
    await mkdir(root.at("docs"));
    await writeFile(root.at("target"), "x");
    await symlink(root.at("target"), root.at("docs", "link"));
    await expect(readCheckout(root.path, "everything")).rejects.toThrow("docs/link is a symbolic link");
  });

  it("ignores a symbolic link outside the registry files in the registry scope", async () => {
    await writeTree(root.path, { "config.json": "{}\n" });
    await symlink(root.at("config.json"), root.at("other"));
    expect([...(await readCheckout(root.path)).keys()]).toEqual(["config.json"]);
  });
});
