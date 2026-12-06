import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { parseIndexFile } from "../../src/index/index.js";
import { FULL_NAME, indexLineText } from "../fixtures.js";

describe("index file", () => {
  it("returns the versions in file order with line numbers", () => {
    const text = `${indexLineText("1.1.0")}\n\n${indexLineText("1.0.0")}\n`;
    const result = parseIndexFile(encodeUtf8(text), FULL_NAME);
    expect(result.ok && result.value.map((entry) => [entry.lineNumber, entry.line.version])).toEqual([
      [1, "1.1.0"],
      [3, "1.0.0"],
    ]);
  });

  it("keeps the raw text of each line", () => {
    const line = indexLineText("1.0.0");
    const result = parseIndexFile(encodeUtf8(`${line}\n`), FULL_NAME);
    expect(result.ok && result.value[0]?.line.raw).toBe(line);
  });

  it("accepts an empty file", () => {
    expect(parseIndexFile(new Uint8Array(0), FULL_NAME)).toEqual({ ok: true, value: [] });
  });

  it("rejects a line of another package and names the line (REQ-PKG-0017)", () => {
    const other = indexLineText("1.0.0", { name: "work/other" });
    const result = parseIndexFile(encodeUtf8(`${indexLineText("0.9.0")}\n${other}\n`), FULL_NAME);
    expect(result).toEqual({ ok: false, message: "line 2: names work/other, not work/wire" });
  });

  it("rejects a version that appears twice (REQ-PKG-0017)", () => {
    const text = `${indexLineText("1.0.0")}\n${indexLineText("1.0.0")}\n`;
    const result = parseIndexFile(encodeUtf8(text), FULL_NAME);
    expect(!result.ok && result.message).toContain("line 2: version 1.0.0 appears twice");
  });

  it("names the line number of a malformed line, counting blank lines (REQ-PKG-0016)", () => {
    const result = parseIndexFile(encodeUtf8(`\n\n{bad\n`), FULL_NAME);
    expect(!result.ok && result.message).toMatch(/^line 3:/);
  });

  it("rejects bytes that are not UTF-8", () => {
    expect(parseIndexFile(new Uint8Array([0xff, 0xfe]), FULL_NAME).ok).toBe(false);
  });
});
