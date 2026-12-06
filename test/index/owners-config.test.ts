import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { parseOwnersFile, parseRegistryConfig } from "../../src/index/index.js";

describe("owners file", () => {
  it("lists the names in file order and skips blank lines", () => {
    expect(parseOwnersFile(encodeUtf8("wire\n\nnet_io\n"))).toEqual({ ok: true, value: ["wire", "net_io"] });
  });
  it("rejects a name that is not a package name", () => {
    expect(parseOwnersFile(encodeUtf8("wire\nBad-Name\n")).ok).toBe(false);
  });
  it("rejects a name listed twice", () => {
    expect(parseOwnersFile(encodeUtf8("wire\nwire\n")).ok).toBe(false);
  });
  it("rejects a line with trailing spaces", () => {
    expect(parseOwnersFile(encodeUtf8("wire \n")).ok).toBe(false);
  });
});

describe("config.json", () => {
  const dl = "https://packages.example.com/{owner}/{name}/{version}.tar";

  it("reads dl and ignores every other field (REQ-PKG-0015)", () => {
    const result = parseRegistryConfig(encodeUtf8(JSON.stringify({ dl, compiler: "0.5.0", other: [1] })));
    expect(result).toEqual({ ok: true, value: { dl } });
  });
  it("accepts a file:// template (REQ-PKG-0012)", () => {
    expect(parseRegistryConfig(encodeUtf8(JSON.stringify({ dl: "file:///r/{owner}/{name}/{version}.tar" }))).ok).toBe(true);
  });
  it.each([
    ["not JSON", "nope"],
    ["not an object", "[]"],
    ["no dl", "{}"],
    ["dl that is not a string", '{"dl":1}'],
    ["dl with a wrong scheme", '{"dl":"http://x/{owner}/{name}/{version}"}'],
    ["dl without {version}", '{"dl":"https://x/{owner}/{name}"}'],
  ])("rejects %s", (_label, text) => {
    expect(parseRegistryConfig(encodeUtf8(text)).ok).toBe(false);
  });
});
