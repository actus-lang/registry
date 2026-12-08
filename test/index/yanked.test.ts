import { describe, expect, it } from "vitest";
import { changesYanked, differsOnlyInYanked, setYanked } from "../../src/index/index.js";
import { indexLineText } from "../fixtures.js";

/** REQ ADR-0145 [Y2] [Y3]: the line keeps every byte but the value of `yanked`. */
describe("setYanked", () => {
  it("changes only the value of yanked at the end of a compiler line", () => {
    const line = indexLineText("1.0.0");
    expect(setYanked(line, true)).toBe(line.replace('"yanked":false}', '"yanked":true}'));
    expect(setYanked(setYanked(line, true), false)).toBe(line);
  });

  it("appends yanked to a line that has none, as the last key", () => {
    const raw = '{"name":"work/wire","version":"1.0.0"}';
    expect(setYanked(raw, true)).toBe('{"name":"work/wire","version":"1.0.0","yanked":true}');
  });

  it("keeps the key order of a line with yanked in the middle", () => {
    expect(setYanked('{"a":1,"yanked":false,"z":2}', true)).toBe('{"a":1,"yanked":true,"z":2}');
  });

  it("keeps a description with escapes byte for byte", () => {
    const line = indexLineText("1.0.0", { description: 'café "quoted" \\ back' });
    expect(setYanked(line, true).replace('"yanked":true}', '"yanked":false}')).toBe(line);
  });

  it("refuses text that is not a JSON object", () => {
    expect(() => setYanked("nope", true)).toThrow("not a JSON object");
  });
});

describe("differsOnlyInYanked and changesYanked", () => {
  const before = indexLineText("1.0.0");

  it("accepts a line that differs in yanked only", () => {
    expect(differsOnlyInYanked(before, setYanked(before, true))).toBe(true);
  });

  it("treats a missing yanked as false", () => {
    const without = '{"name":"work/wire","version":"1.0.0"}';
    expect(differsOnlyInYanked(without, '{"name":"work/wire","version":"1.0.0","yanked":true}')).toBe(true);
    expect(differsOnlyInYanked(without, '{"name":"work/wire","version":"1.0.0","yanked":false}')).toBe(false);
  });

  it("refuses another key that changes with it", () => {
    const other = setYanked(indexLineText("1.0.0", { runtime: "std" }), true);
    expect(differsOnlyInYanked(before, other)).toBe(false);
    expect(changesYanked(before, other)).toBe(true);
  });

  it("refuses a line whose keys are reordered", () => {
    expect(differsOnlyInYanked('{"a":1,"b":2,"yanked":false}', '{"b":2,"a":1,"yanked":true}')).toBe(false);
  });

  it("refuses an unchanged line and text that is not JSON", () => {
    expect(differsOnlyInYanked(before, before)).toBe(false);
    expect(differsOnlyInYanked("x", before)).toBe(false);
    expect(changesYanked(before, before)).toBe(false);
  });
});
