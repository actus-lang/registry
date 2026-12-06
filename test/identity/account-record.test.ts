import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { formatAccountRecord, parseAccountRecord } from "../../src/identity/index.js";

const parse = (text: string) => parseAccountRecord(encodeUtf8(text));

describe("account record", () => {
  it("writes a user in the contract form", () => {
    expect(formatAccountRecord({ provider: "github", id: 7, kind: "user" })).toBe('{"id":7,"kind":"user","provider":"github"}\n');
  });

  it("writes an organization with publishers in the contract form", () => {
    const text = formatAccountRecord({ provider: "github", id: 7, kind: "organization", publishers: [1, 2] });
    expect(text).toBe('{"id":7,"kind":"organization","provider":"github","publishers":[1,2]}\n');
  });

  it("reads a user", () => {
    expect(parse('{"id":7,"kind":"user","provider":"github"}\n')).toEqual({ ok: true, value: { provider: "github", id: 7, kind: "user" } });
  });

  it("reads an organization without publishers", () => {
    expect(parse('{"id":7,"kind":"organization","provider":"github"}\n').ok).toBe(true);
  });

  it.each([
    ["spaces", '{"id":7, "kind":"user","provider":"github"}\n'],
    ["no newline", '{"id":7,"kind":"user","provider":"github"}'],
    ["key order", '{"provider":"github","id":7,"kind":"user"}\n'],
    ["another provider", '{"provider":"gitlab","id":7,"kind":"user"}\n'],
    ["a string id", '{"id":"7","kind":"user","provider":"github"}\n'],
    ["a zero id", '{"id":0,"kind":"user","provider":"github"}\n'],
    ["another kind", '{"id":7,"kind":"bot","provider":"github"}\n'],
    ["an unknown field", '{"id":7,"kind":"user","provider":"github","name":"x"}\n'],
    ["publishers on a user", '{"id":7,"kind":"user","provider":"github","publishers":[1]}\n'],
    ["a publisher listed twice", '{"id":7,"kind":"organization","provider":"github","publishers":[1,1]}\n'],
    ["a publisher that is not an id", '{"id":7,"kind":"organization","provider":"github","publishers":["a"]}\n'],
    ["not JSON", "nope\n"],
    ["an array", "[]\n"],
  ])("rejects %s", (_label, text) => {
    expect(parse(text).ok).toBe(false);
  });
});
