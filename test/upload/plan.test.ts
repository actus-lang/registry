import { describe, expect, it } from "vitest";
import { treeOf } from "../../src/publication/index.js";
import { planUpload } from "../../src/upload/index.js";
import { FULL_NAME, OWNER, firstPublication, indexLineText, secondVersion } from "../fixtures.js";
import { appendedVersion } from "./upload-fixtures.js";

describe("planUpload", () => {
  it("plans a first publication with its files", () => {
    const { base, head } = firstPublication();
    const plan = planUpload(treeOf(base), treeOf(head));
    expect(plan.publications.map((entry) => [entry.owner, entry.name, entry.version, entry.indexPath, entry.ownersPath, entry.provenancePath])).toEqual([
      [OWNER, "wire", "1.0.0", `index/${FULL_NAME}`, `owners/${OWNER}`, `provenance/${FULL_NAME}/1.0.0.json`],
    ]);
  });

  it("plans only the appended line of a second version, with its checksum", () => {
    const { base, head } = secondVersion();
    const [only, ...rest] = planUpload(treeOf(base), treeOf(head)).publications;
    expect(rest).toEqual([]);
    expect([only?.version, only?.sha256]).toEqual(["1.1.0", only?.line.sha256]);
  });

  it("plans nothing when nothing was published", () => {
    const { before } = appendedVersion();
    expect(planUpload(before, before).publications).toEqual([]);
  });

  it("ignores changes outside the publication files", () => {
    const { before, after } = appendedVersion();
    const changed = new Map(after).set("README.md", new Uint8Array([1]));
    expect(planUpload(before, changed).publications).toHaveLength(1);
  });

  it("refuses an index file whose old line changed", () => {
    const { base, head } = secondVersion();
    head[`index/${FULL_NAME}`] = `${indexLineText("1.0.0", { yanked: true })}\n${indexLineText("1.1.0")}\n`;
    expect(() => planUpload(treeOf(base), treeOf(head))).toThrow("not changed by appending");
  });

  it("refuses an index file that lost a line", () => {
    const { base, head } = secondVersion();
    head[`index/${FULL_NAME}`] = "";
    expect(() => planUpload(treeOf(base), treeOf(head))).toThrow("not changed by appending");
  });

  it("refuses a deleted registry file", () => {
    const { before, after } = appendedVersion();
    const smaller = new Map(after);
    smaller.delete(`provenance/${FULL_NAME}/1.0.0.json`);
    expect(() => planUpload(before, smaller)).toThrow("was deleted");
  });

  it("refuses a changed provenance file", () => {
    const { before, after } = appendedVersion();
    const changed = new Map(after).set(`provenance/${FULL_NAME}/1.0.0.json`, new Uint8Array([1]));
    expect(() => planUpload(before, changed)).toThrow("provenance is written once");
  });

  it("refuses a new line without its provenance file", () => {
    const { before, after } = appendedVersion();
    const broken = new Map(after);
    broken.delete(`provenance/${FULL_NAME}/1.1.0.json`);
    expect(() => planUpload(before, broken)).toThrow("no provenance file");
  });

  it("refuses a new line without its names file", () => {
    const { before, after } = appendedVersion();
    const without = (tree: ReadonlyMap<string, Uint8Array>) => new Map([...tree].filter(([path]) => path !== `owners/${OWNER}`));
    expect(() => planUpload(without(before), without(after))).toThrow("no names file");
  });
});
