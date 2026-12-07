import { describe, expect, it } from "vitest";
import { inspectPublication } from "../../src/publication/index.js";
import { ACCOUNT_TEXT, type Files, FULL_NAME, SOURCE_TEXT, firstPublication, indexLineText, provenanceText, secondVersion, treeOf } from "../fixtures.js";

type Scenario = { base: Files; head: Files };

function inspect(scenario: Scenario, change: (head: Files, base: Files) => void = () => undefined) {
  const head = { ...scenario.head };
  const base = { ...scenario.base };
  change(head, base);
  return inspectPublication(treeOf(base), treeOf(head));
}

function codesOf(scenario: Scenario, change?: (head: Files, base: Files) => void): string[] {
  return inspect(scenario, change).findings.map((entry) => entry.code);
}

const INDEX = `index/${FULL_NAME}`;
const PROVENANCE_1_0 = `provenance/${FULL_NAME}/1.0.0.json`;

describe("accepted publications", () => {
  it("accepts the first publication of a user owner", () => {
    const result = inspect(firstPublication());
    expect(result.findings).toEqual([]);
    expect(result.publication).toMatchObject({ owner: "work", packageName: "wire", version: "1.0.0", accountIsNew: true, bindingIsNew: true });
  });

  it("accepts a second version of an existing package", () => {
    const result = inspect(secondVersion());
    expect(result.findings).toEqual([]);
    expect(result.publication).toMatchObject({ version: "1.1.0", accountIsNew: false, bindingIsNew: false });
  });

  it("accepts a second package of an owner with the names file extended", () => {
    const base = secondVersion().head;
    const line = indexLineText("1.0.0", { name: "work/net" });
    const head = {
      ...base,
      "index/work/net": `${line}\n`,
      "owners/work": "wire\nnet\n",
      "sources/work/net": SOURCE_TEXT,
      "provenance/work/net/1.0.0.json": provenanceText("1.0.0"),
    };
    expect(codesOf({ base, head })).toEqual([]);
  });

  it("accepts an organization owner with publishers", () => {
    const scenario = firstPublication();
    const record = `{"id":1234567,"kind":"organization","provider":"github","publishers":[7,8]}\n`;
    expect(codesOf(scenario, (head) => (head["accounts/work"] = record))).toEqual([]);
  });
});

describe("paths", () => {
  it("rejects a deleted file", () => {
    expect(codesOf(secondVersion(), (head) => delete head["README.md"])).toEqual(["PATH_DELETED"]);
  });

  it("rejects a file outside the allowed directories", () => {
    expect(codesOf(firstPublication(), (head) => (head["README.md"] = "changed\n"))).toEqual(["PATH_NOT_ALLOWED"]);
  });

  it("rejects a changed workflow", () => {
    const codes = codesOf(firstPublication(), (head) => (head[".github/workflows/verify.yml"] = "evil\n"));
    expect(codes).toEqual(["PATH_NOT_ALLOWED"]);
  });

  it("rejects a changed config.json", () => {
    expect(codesOf(firstPublication(), (head) => (head["config.json"] = "{}\n"))).toEqual(["PATH_NOT_ALLOWED"]);
  });

  it("rejects an archive added to the pull request", () => {
    expect(codesOf(firstPublication(), (head) => (head["archives/work/wire/1.0.0.tar"] = "x"))).toEqual(["PATH_NOT_ALLOWED"]);
  });

  it("rejects a malformed path under an allowed directory", () => {
    expect(codesOf(firstPublication(), (head) => (head["index/work"] = "x"))).toContain("PATH_SHAPE");
  });

  it("rejects an unrelated file of the registry", () => {
    expect(codesOf(firstPublication(), (head) => (head["owners/other"] = "x\n"))).toEqual(["UNRELATED_CHANGE"]);
  });
});

describe("one publication per pull request", () => {
  it("rejects a pull request that changes no index file", () => {
    expect(codesOf(firstPublication(), (head) => delete head[INDEX])).toContain("NO_PUBLICATION");
  });

  it("rejects two new lines in one index file", () => {
    const codes = codesOf(secondVersion(), (head) => (head[INDEX] += `${indexLineText("1.2.0")}\n`));
    expect(codes).toEqual(["MULTIPLE_PUBLICATIONS"]);
  });

  it("rejects new lines in two index files", () => {
    const codes = codesOf(firstPublication(), (head) => (head["index/work/net"] = `${indexLineText("1.0.0", { name: "work/net" })}\n`));
    expect(codes).toEqual(["MULTIPLE_PUBLICATIONS"]);
  });
});

describe("index file", () => {
  it("rejects a changed existing line", () => {
    const codes = codesOf(secondVersion(), (head) => {
      head[INDEX] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n`;
    });
    expect(codes).toEqual(["INDEX_BASE_CHANGED"]);
  });

  it("rejects existing lines that are reordered", () => {
    const codes = codesOf(secondVersion(), (head) => {
      head[INDEX] = `${indexLineText("1.1.0")}\n${indexLineText("1.0.0")}\n`;
    });
    expect(codes).toEqual(["INDEX_BASE_CHANGED"]);
  });

  it("rejects an existing line that is removed", () => {
    expect(codesOf(secondVersion(), (head) => (head[INDEX] = `${indexLineText("1.1.0")}\n`))).toEqual(["INDEX_BASE_CHANGED"]);
  });

  it("rejects an existing line that is only reformatted", () => {
    const spaced = indexLineText("1.0.0").replace('"compiler":', '"compiler": ');
    const codes = codesOf(secondVersion(), (head) => (head[INDEX] = `${spaced}\n${indexLineText("1.1.0")}\n`));
    expect(codes).toEqual(["INDEX_BASE_CHANGED"]);
  });

  it("rejects a new line glued to an existing last line without a newline", () => {
    const codes = codesOf(secondVersion(), (head, base) => {
      base[INDEX] = indexLineText("1.0.0");
      head[INDEX] = `${indexLineText("1.0.0")}${indexLineText("1.1.0")}\n`;
    });
    expect(codes).toEqual(["INDEX_BASE_CHANGED"]);
  });

  it("rejects a new line that does not end with a newline", () => {
    const codes = codesOf(secondVersion(), (head) => (head[INDEX] = `${indexLineText("1.0.0")}\n${indexLineText("1.1.0")}`));
    expect(codes).toEqual(["INDEX_APPEND_FORM"]);
  });

  it("rejects a blank line added", () => {
    expect(codesOf(secondVersion(), (head) => (head[INDEX] += "\n"))).toEqual(["INDEX_APPEND_FORM"]);
  });

  it("rejects a new line that is not valid", () => {
    const codes = codesOf(secondVersion(), (head) => (head[INDEX] = `${indexLineText("1.0.0")}\n{"name":"work/wire"}\n`));
    expect(codes).toEqual(["INDEX_LINE_INVALID"]);
  });

  it("rejects a new line whose name is not the file path", () => {
    const line = indexLineText("1.1.0", { name: "work/other" });
    expect(codesOf(secondVersion(), (head) => (head[INDEX] = `${indexLineText("1.0.0")}\n${line}\n`))).toEqual(["INDEX_NAME_MISMATCH"]);
  });

  it("rejects a version that is already published", () => {
    const codes = codesOf(secondVersion(), (head) => (head[INDEX] = `${indexLineText("1.0.0")}\n${indexLineText("1.0.0", { sha256: `sha256:${"9".repeat(64)}` })}\n`));
    expect(codes).toEqual(["INDEX_VERSION_EXISTS"]);
  });

  it("rejects an existing index file that is not valid", () => {
    const codes = codesOf(secondVersion(), (head, base) => {
      base[INDEX] = "{broken\n";
      head[INDEX] = `{broken\n${indexLineText("1.1.0")}\n`;
    });
    expect(codes).toEqual(["INDEX_BASE_INVALID"]);
  });
});

describe("names file", () => {
  it("rejects a names file that does not list the package", () => {
    expect(codesOf(firstPublication(), (head) => (head["owners/work"] = "other\n"))).toEqual(["OWNERS_NAME_MISSING"]);
  });

  it("rejects a missing names file", () => {
    expect(codesOf(firstPublication(), (head) => delete head["owners/work"])).toEqual(["OWNERS_NAME_MISSING"]);
  });

  it("rejects a previous name that changed", () => {
    const codes = codesOf(secondVersion(), (head) => (head["owners/work"] = "renamed\nwire\n"));
    expect(codes).toEqual(["OWNERS_CHANGED"]);
  });

  it("rejects the name appended twice", () => {
    expect(codesOf(firstPublication(), (head) => (head["owners/work"] = "wire\nwire\n"))).toEqual(["OWNERS_INVALID"]);
  });

  it("rejects a name listed already that is appended again", () => {
    expect(codesOf(secondVersion(), (head) => (head["owners/work"] = "wire\nwire\n"))).toEqual(["OWNERS_INVALID"]);
  });

  it("rejects another name added next to the package name", () => {
    expect(codesOf(firstPublication(), (head) => (head["owners/work"] = "wire\nextra\n"))).toEqual(["OWNERS_CHANGED"]);
  });
});

describe("provenance file", () => {
  it("rejects a missing provenance file", () => {
    expect(codesOf(firstPublication(), (head) => delete head[PROVENANCE_1_0])).toEqual(["PROVENANCE_MISSING"]);
  });

  it("rejects a provenance file that already exists", () => {
    const scenario = secondVersion();
    const codes = codesOf(scenario, (head, base) => {
      base["provenance/work/wire/1.1.0.json"] = provenanceText("1.1.0");
      head["provenance/work/wire/1.1.0.json"] = provenanceText("1.1.0");
    });
    expect(codes).toContain("PROVENANCE_EXISTS");
  });

  it.each([
    ["spaces", (text: string) => text.replace(",", ", ")],
    ["no newline at the end", (text: string) => text.trimEnd()],
    ["two newlines at the end", (text: string) => `${text}\n`],
    ["key order", (text: string) => text.replace(/^\{(.*?),("directory":"[^"]*")/, "{$2,$1")],
    ["an extra key", (text: string) => text.replace("}", ',"extra":1}')],
    ["an upper case commit", (text: string) => text.replace(/a{40}/, "A".repeat(40))],
    ["a short commit", (text: string) => text.replace(/a{40}/, "abc")],
  ])("rejects provenance with %s", (_label, damage) => {
    const codes = codesOf(firstPublication(), (head) => (head[PROVENANCE_1_0] = damage(provenanceText("1.0.0"))));
    expect(codes).toEqual(["PROVENANCE_FORM"]);
  });

  it("rejects a tag that is not v<version>", () => {
    const codes = codesOf(firstPublication(), (head) => (head[PROVENANCE_1_0] = provenanceText("1.0.0").replace('"v1.0.0"', '"v1.0.1"')));
    expect(codes).toEqual(["PROVENANCE_TAG"]);
  });

  it("rejects a root tag when the package is in a directory", () => {
    const damaged = provenanceText("1.0.0", "libs/wire").replace('"libs/wire/v1.0.0"', '"v1.0.0"');
    expect(codesOf(firstPublication(), (head) => (head[PROVENANCE_1_0] = damaged))).toEqual(["PROVENANCE_TAG"]);
  });

  it("accepts the tag <directory>/v<version> for a package below the root", () => {
    expect(codesOf(firstPublication(), (head) => (head[PROVENANCE_1_0] = provenanceText("1.0.0", "libs/wire")))).toEqual([]);
  });
});

describe("account and source records", () => {
  it("rejects a changed account record", () => {
    const codes = codesOf(secondVersion(), (head) => (head["accounts/work"] = ACCOUNT_TEXT.replace("1234567", "999")));
    expect(codes).toEqual(["ACCOUNT_RECORD_CHANGED"]);
  });

  it("rejects a missing account record on the first publication", () => {
    expect(codesOf(firstPublication(), (head) => delete head["accounts/work"])).toEqual(["ACCOUNT_RECORD_MISSING"]);
  });

  it("rejects an account record with spaces", () => {
    const codes = codesOf(firstPublication(), (head) => (head["accounts/work"] = '{"id": 1234567,"kind":"user","provider":"github"}\n'));
    expect(codes).toEqual(["ACCOUNT_RECORD_INVALID"]);
  });

  it("rejects publishers on a user", () => {
    const record = '{"id":1234567,"kind":"user","provider":"github","publishers":[1]}\n';
    expect(codesOf(firstPublication(), (head) => (head["accounts/work"] = record))).toEqual(["ACCOUNT_RECORD_INVALID"]);
  });

  it("rejects a changed source binding", () => {
    const codes = codesOf(secondVersion(), (head) => (head["sources/work/wire"] = SOURCE_TEXT.replace("555", "556")));
    expect(codes).toEqual(["SOURCE_RECORD_CHANGED"]);
  });

  it("rejects a missing source binding on the first publication", () => {
    expect(codesOf(firstPublication(), (head) => delete head["sources/work/wire"])).toEqual(["SOURCE_RECORD_MISSING"]);
  });

  it("rejects a source binding in a form other than the contract", () => {
    const codes = codesOf(firstPublication(), (head) => (head["sources/work/wire"] = '{"provider":"github","repository_id":"555"}\n'));
    expect(codes).toEqual(["SOURCE_RECORD_INVALID"]);
  });

  it("rejects a pull request that adds a binding for the second version when it was missing", () => {
    const scenario = secondVersion();
    const codes = codesOf(scenario, (head, base) => {
      delete base["sources/work/wire"];
      delete head["sources/work/wire"];
    });
    expect(codes).toEqual(["SOURCE_RECORD_MISSING"]);
  });
});

describe("maintenance pull requests", () => {
  const base = { ...firstPublication().base, "stores.json": "{}\n" };
  const maintenance = (change: (head: Files) => void) => {
    const head = { ...base };
    change(head);
    return inspectPublication(treeOf(base), treeOf(head));
  };

  it.each([
    ["a workflow change", (head: Files) => (head[".github/workflows/verify.yml"] = "name: other\n")],
    ["a README change", (head: Files) => (head["README.md"] = "changed\n")],
    ["config.json and stores.json", (head: Files) => { head["config.json"] = "{}\n"; head["stores.json"] = "[]\n"; }],
    ["a deleted workflow", (head: Files) => delete head[".github/workflows/verify.yml"]],
    ["an empty diff", () => undefined],
  ])("passes %s as maintenance with no finding", (_name, change) => {
    const result = maintenance(change);
    expect(result.kind).toBe("maintenance");
    expect(result.findings).toEqual([]);
    expect(result.publication).toBeUndefined();
  });

  it("refuses a publication with a README change", () => {
    const result = inspect(firstPublication(), (head) => (head["README.md"] = "changed\n"));
    expect(result.kind).toBe("publication");
    expect(result.findings.map((entry) => entry.code)).toEqual(["PATH_NOT_ALLOWED"]);
    expect(result.findings[0]?.path).toBe("README.md");
  });

  it("refuses a publication with a deleted workflow", () => {
    expect(codesOf(firstPublication(), (head, base) => { base[".github/workflows/verify.yml"] = "x\n"; delete head[".github/workflows/verify.yml"]; })).toEqual(["PATH_DELETED"]);
  });

  it("still asks for an index line when only an owners file changes", () => {
    const result = maintenance((head) => (head["owners/other"] = "wire\n"));
    expect(result.kind).toBe("publication");
    expect(result.findings.map((entry) => entry.code)).toEqual(["NO_PUBLICATION"]);
  });
});
