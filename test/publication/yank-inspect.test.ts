import { describe, expect, it } from "vitest";
import { inspectPublication } from "../../src/publication/index.js";
import { setYanked } from "../../src/index/index.js";
import { type Files, FULL_NAME, OWNER, USER_ID, indexLineText, provenanceText, treeOf, yankPullRequest } from "../fixtures.js";

const INDEX = `index/${FULL_NAME}`;

function inspect(scenario: { base: Files; head: Files }) {
  return inspectPublication(treeOf(scenario.base), treeOf(scenario.head));
}

function codes(scenario: { base: Files; head: Files }): string[] {
  return inspect(scenario).findings.map((entry) => entry.code);
}

/** REQ ADR-0145 [Y3]: the tree rules of the kind `yank`. */
describe("a yank pull request", () => {
  it("is the kind yank and names the version, the new value and the owner account", () => {
    const result = inspect(yankPullRequest(true));
    expect(result.kind).toBe("yank");
    expect(result.findings).toEqual([]);
    expect(result.yank).toMatchObject({ owner: OWNER, packageName: "wire", version: "1.0.0", yanked: true, account: { id: USER_ID } });
  });

  it("is also the kind yank when it takes a yank back", () => {
    const scenario = yankPullRequest(false);
    scenario.base[INDEX] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n`;
    const result = inspect(scenario);
    expect([result.kind, result.findings, result.yank?.yanked]).toEqual(["yank", [], false]);
  });

  it("is refused when it also changes another key of the line", () => {
    const scenario = yankPullRequest();
    scenario.head[INDEX] = `${indexLineText("1.0.0", { yanked: true, runtime: "std" })}\n${indexLineText("1.1.0")}\n`;
    expect(inspect(scenario).kind).toBe("yank");
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it yanks two lines", () => {
    const scenario = yankPullRequest();
    scenario.head[INDEX] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0", { yanked: true })}\n`;
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it changes another line besides the yanked one", () => {
    const scenario = yankPullRequest();
    scenario.head[INDEX] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0", { runtime: "std" })}\n`;
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it changes another file, such as a record", () => {
    const scenario = yankPullRequest();
    scenario.head["owners/work"] = "wire\nother\n";
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it adds a file outside the registry directories, such as a workflow", () => {
    const scenario = yankPullRequest();
    scenario.head[".github/workflows/verify.yml"] = "name: changed\n";
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it also adds a provenance file", () => {
    const scenario = yankPullRequest();
    scenario.head[`provenance/${FULL_NAME}/1.2.0.json`] = provenanceText("1.2.0");
    expect(codes(scenario)).toEqual(["YANK_NOT_ALONE"]);
  });

  it("is refused when it needs an account record and base has none", () => {
    const scenario = yankPullRequest();
    delete scenario.base["accounts/work"];
    delete scenario.head["accounts/work"];
    expect(codes(scenario)).toEqual(["ACCOUNT_RECORD_MISSING"]);
  });

  it("is refused when it yanks two packages", () => {
    const scenario = yankPullRequest();
    const other = (name: string): string => `${indexLineText("1.0.0", { name: `work/${name}` })}\n`;
    scenario.base["index/work/other"] = other("other");
    scenario.head["index/work/other"] = `${setYanked(indexLineText("1.0.0", { name: "work/other" }), true)}\n`;
    expect(codes(scenario).every((code) => code === "YANK_NOT_ALONE")).toBe(true);
    expect(codes(scenario).length).toBeGreaterThan(0);
  });

  it("is not a yank when a line is appended together with a change of yanked: it stays a refused publication", () => {
    const scenario = yankPullRequest();
    scenario.head[INDEX] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n${indexLineText("1.2.0")}\n`;
    scenario.head[`provenance/${FULL_NAME}/1.2.0.json`] = provenanceText("1.2.0");
    const result = inspect(scenario);
    expect(result.kind).toBe("publication");
    expect(result.findings.map((entry) => entry.code)).toEqual(["INDEX_BASE_CHANGED"]);
  });
});
