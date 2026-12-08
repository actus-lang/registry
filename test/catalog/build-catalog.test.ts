import { describe, expect, it } from "vitest";
import { buildCatalog, formatCatalog } from "../../src/catalog/index.js";
import { COMMIT, OTHER_COMMIT, indexLineText, treeOf } from "../fixtures.js";
import { formatProvenance } from "../../src/source/index.js";

type Entry = Record<string, unknown>;

function lineOf(name: string, version: string, overrides: Entry = {}): string {
  return indexLineText(version, { name, ...overrides });
}

function provenance(name: string, version: string, repository = `https://github.com/${name}`): [string, string] {
  const [owner = "", packageName = ""] = name.split("/");
  const text = formatProvenance({ commit: COMMIT, directory: "", repository, tag: `v${version}` });
  return [`provenance/${owner}/${packageName}/${version}.json`, text];
}

function treeFor(name: string, lines: readonly string[], provenances: readonly [string, string][] = []) {
  return treeOf({ [`index/${name}`]: `${lines.join("\n")}\n`, ...Object.fromEntries(provenances) });
}

/** REQ ADR-0144 [S2] [S3]: the catalog is built from index/ and provenance/ alone. */
describe("buildCatalog: the entry of a package", () => {
  it("takes the newest release, its facts, every open version oldest first and the repository of the newest provenance", () => {
    const tree = treeFor(
      "work/wire",
      [
        lineOf("work/wire", "0.1.4", { description: "newest", runtime: "std", effects: ["fs"] }),
        lineOf("work/wire", "0.1.0", { description: "oldest" }),
        lineOf("work/wire", "0.1.3"),
      ],
      [provenance("work/wire", "0.1.4", "https://github.com/work/new"), provenance("work/wire", "0.1.0", "https://github.com/work/old")],
    );
    expect(buildCatalog(tree)).toEqual({
      version: 1,
      packages: [
        {
          name: "work/wire",
          description: "newest",
          version: "0.1.4",
          versions: ["0.1.0", "0.1.3", "0.1.4"],
          runtime: "std",
          effects: ["fs"],
          repository: "https://github.com/work/new",
        },
      ],
    });
  });

  it("leaves description out when the line has none, or an empty or non-text one", () => {
    for (const description of [undefined, "", 7]) {
      const tree = treeFor("work/wire", [lineOf("work/wire", "1.0.0", description === undefined ? {} : { description })], [provenance("work/wire", "1.0.0")]);
      expect(Object.keys(buildCatalog(tree).packages[0] ?? {})).not.toContain("description");
    }
  });

  it("chooses the newest version that is not a pre-release, even when a pre-release is newer", () => {
    const tree = treeFor("work/wire", [lineOf("work/wire", "1.0.0", { runtime: "core" }), lineOf("work/wire", "2.0.0-rc.1", { runtime: "std" })]);
    const [entry] = buildCatalog(tree).packages;
    expect([entry?.version, entry?.runtime, entry?.versions]).toEqual(["1.0.0", "core", ["1.0.0", "2.0.0-rc.1"]]);
  });

  it("chooses the newest pre-release when every open version is one", () => {
    const tree = treeFor("work/wire", [lineOf("work/wire", "1.0.0-beta.2"), lineOf("work/wire", "1.0.0-beta.11"), lineOf("work/wire", "1.0.0-alpha")]);
    const [entry] = buildCatalog(tree).packages;
    expect([entry?.version, entry?.versions]).toEqual(["1.0.0-beta.11", ["1.0.0-alpha", "1.0.0-beta.2", "1.0.0-beta.11"]]);
  });

  it("orders versions as numbers, not as text", () => {
    const tree = treeFor("work/wire", [lineOf("work/wire", "0.9.0"), lineOf("work/wire", "0.10.0")]);
    const [entry] = buildCatalog(tree).packages;
    expect([entry?.version, entry?.versions]).toEqual(["0.10.0", ["0.9.0", "0.10.0"]]);
  });

  it("skips a yanked version everywhere in the entry, but still uses its provenance for the repository when it is the newest", () => {
    const tree = treeFor(
      "work/wire",
      [lineOf("work/wire", "1.0.0", { description: "good" }), lineOf("work/wire", "1.1.0", { yanked: true, description: "bad" })],
      [provenance("work/wire", "1.1.0", "https://github.com/work/moved"), provenance("work/wire", "1.0.0")],
    );
    expect(buildCatalog(tree).packages[0]).toMatchObject({ version: "1.0.0", description: "good", versions: ["1.0.0"], repository: "https://github.com/work/moved" });
  });

  it("leaves the package out when every version is yanked", () => {
    const tree = treeFor("work/wire", [lineOf("work/wire", "1.0.0", { yanked: true })]);
    expect(buildCatalog(tree).packages).toEqual([]);
  });

  it("leaves repository out when no provenance record exists", () => {
    const [entry] = buildCatalog(treeFor("work/wire", [lineOf("work/wire", "1.0.0")])).packages;
    expect(entry).toBeDefined();
    expect(Object.keys(entry ?? {})).not.toContain("repository");
  });
});

describe("buildCatalog: the file", () => {
  it("sorts the packages by name", () => {
    const tree = treeOf({
      "index/zed/a": `${lineOf("zed/a", "1.0.0")}\n`,
      "index/alpha/b": `${lineOf("alpha/b", "1.0.0")}\n`,
      "index/alpha/a": `${lineOf("alpha/a", "1.0.0")}\n`,
    });
    expect(buildCatalog(tree).packages.map((entry) => entry.name)).toEqual(["alpha/a", "alpha/b", "zed/a"]);
  });

  it("ignores files that are not index files", () => {
    const tree = treeOf({ "owners/work": "wire\n", "config.json": "{}", "README.md": "x\n", [`index/work/wire`]: `${lineOf("work/wire", "1.0.0")}\n` });
    expect(buildCatalog(tree).packages).toHaveLength(1);
  });

  it("is an empty list for an empty index", () => {
    expect(formatCatalog(buildCatalog(treeOf({})))).toBe('{"version":1,"packages":[]}\n');
  });

  it("writes the keys of the specification in order, compact, with a newline", () => {
    const tree = treeFor("work/wire", [lineOf("work/wire", "0.1.4", { description: "d", runtime: "std", effects: [] })], [provenance("work/wire", "0.1.4")]);
    expect(formatCatalog(buildCatalog(tree))).toBe(
      '{"version":1,"packages":[{"name":"work/wire","description":"d","version":"0.1.4","versions":["0.1.4"],"runtime":"std","effects":[],"repository":"https://github.com/work/wire"}]}\n',
    );
  });

  it("is the same for the same index whatever the order of the files", () => {
    const files = { "index/b/b": `${lineOf("b/b", "1.0.0")}\n`, "index/a/a": `${lineOf("a/a", "1.0.0")}\n` };
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    expect(formatCatalog(buildCatalog(treeOf(files)))).toBe(formatCatalog(buildCatalog(treeOf(reversed))));
  });

  it("refuses an index file that is not valid, and a provenance record that is not valid", () => {
    expect(() => buildCatalog(treeOf({ "index/work/wire": "not json\n" }))).toThrow("index/work/wire");
    const broken = treeOf({ "index/work/wire": `${lineOf("work/wire", "1.0.0")}\n`, "provenance/work/wire/1.0.0.json": `{"commit":"${OTHER_COMMIT}"}\n` });
    expect(() => buildCatalog(broken)).toThrow("provenance/work/wire/1.0.0.json");
  });
});
