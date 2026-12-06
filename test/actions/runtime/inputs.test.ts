import { describe, expect, it } from "vitest";
import { inputVariable, readInput, requireInput } from "../../../src/actions/runtime/index.js";

describe("inputVariable", () => {
  it("upper-cases the name and keeps hyphens", () => {
    expect(inputVariable("github-token")).toBe("INPUT_GITHUB-TOKEN");
  });

  it("turns spaces into underscores", () => {
    expect(inputVariable("work dir")).toBe("INPUT_WORK_DIR");
  });
});

describe("readInput", () => {
  it("returns the trimmed value", () => {
    expect(readInput({ "INPUT_GITHUB-TOKEN": "  abc \n" }, "github-token")).toBe("abc");
  });

  it("treats an empty or blank value as absent", () => {
    expect(readInput({ INPUT_BASE: "  " }, "base")).toBeUndefined();
    expect(readInput({}, "base")).toBeUndefined();
  });
});

describe("requireInput", () => {
  it("names the missing input", () => {
    expect(() => requireInput({}, "actus")).toThrow('the input "actus" is required');
  });

  it("returns a given input", () => {
    expect(requireInput({ INPUT_ACTUS: "/bin/actus" }, "actus")).toBe("/bin/actus");
  });
});
