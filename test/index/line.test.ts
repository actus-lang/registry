import { describe, expect, it } from "vitest";
import { parseIndexLine } from "../../src/index/index.js";
import { CHECKSUM, FULL_NAME, indexLineText } from "../fixtures.js";

function mustParse(text: string) {
  const result = parseIndexLine(text);
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

describe("index line", () => {
  it("reads the required fields and keeps the raw text", () => {
    const raw = indexLineText("1.0.0");
    const line = mustParse(raw);
    expect(line).toMatchObject({ raw, name: FULL_NAME, owner: "work", packageName: "wire", version: "1.0.0", sha256: CHECKSUM });
  });

  it("defaults the optional fields", () => {
    const raw = JSON.stringify({ compiler: "0.4.0", name: FULL_NAME, runtime: "core", sha256: CHECKSUM, version: "1.0.0" });
    expect(mustParse(raw)).toMatchObject({ dependencies: [], effects: [], yanked: false });
  });

  it("reads dependencies, effects, interface and yanked", () => {
    const dependency = { name: "x", package: "a/b", requirement: "^1.0", registry: "https://r.example" };
    const line = mustParse(indexLineText("1.0.0", { dependencies: [dependency], effects: ["clock"], yanked: true }));
    expect(line).toMatchObject({ dependencies: [dependency], effects: ["clock"], yanked: true });
  });

  it("ignores fields it does not know (REQ-PKG-0015)", () => {
    expect(mustParse(indexLineText("1.0.0", { future: 1 })).fields["future"]).toBe(1);
  });

  it.each([
    ["not JSON", "{nope"],
    ["not an object", "[1]"],
    ["no name", JSON.stringify({ compiler: "0.4.0", runtime: "core", sha256: CHECKSUM, version: "1.0.0" })],
  ])("rejects %s", (_label, text) => {
    expect(parseIndexLine(text).ok).toBe(false);
  });

  it.each([
    ["name without owner", { name: "wire" }],
    ["malformed version", { version: "1.0" }],
    ["malformed checksum", { sha256: "sha256:abc" }],
    ["malformed compiler", { compiler: "new" }],
    ["unknown runtime", { runtime: "wasm" }],
    ["malformed interface", { interface: "sha256:zz" }],
    ["non-boolean yanked", { yanked: "no" }],
    ["effects that are not names", { effects: [1] }],
    ["dependencies that are not a list", { dependencies: {} }],
    ["a dependency without a requirement", { dependencies: [{ name: "x", package: "a/b" }] }],
    ["a version as a number", { version: 1 }],
  ])("rejects %s", (_label, overrides) => {
    expect(parseIndexLine(indexLineText("1.0.0", overrides)).ok).toBe(false);
  });
});
