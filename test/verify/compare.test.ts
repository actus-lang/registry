import { describe, expect, it } from "vitest";
import { compareRebuilt } from "../../src/verify/compare.js";

const options = { fieldPrefix: "", path: "index/work/wire" };

describe("compareRebuilt", () => {
  it("finds nothing when the texts are equal", () => {
    expect(compareRebuilt({ ...options, expected: '{"a":1}', actual: '{"a":1}' })).toEqual([]);
  });

  it("names the one field that differs and the expected value", () => {
    const [only, ...rest] = compareRebuilt({ ...options, expected: '{"a":1,"b":"x"}', actual: '{"a":1,"b":"y"}' });
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ code: "REBUILD_MISMATCH", field: "b", expected: '"x"', actual: '"y"' });
  });

  it("names every field that differs, in alphabetical order", () => {
    const fields = compareRebuilt({ ...options, expected: '{"b":2,"a":1}', actual: '{"a":9,"b":8}' }).map((entry) => entry.field);
    expect(fields).toEqual(["a", "b"]);
  });

  it("names a field that is absent from the pull request", () => {
    const [only] = compareRebuilt({ ...options, expected: '{"a":1,"b":2}', actual: '{"a":1}' });
    expect(only).toMatchObject({ field: "b", expected: "2", actual: "(absent)" });
  });

  it("names the whole text when only spacing differs", () => {
    const [only] = compareRebuilt({ ...options, expected: '{"a":1}', actual: '{"a": 1}' });
    expect(only).toMatchObject({ field: "(whole text)", expected: '{"a":1}' });
  });

  it("prefixes the field names", () => {
    const [only] = compareRebuilt({ fieldPrefix: "provenance.", path: "p", expected: '{"commit":"a"}', actual: '{"commit":"b"}' });
    expect(only?.field).toBe("provenance.commit");
  });
});
