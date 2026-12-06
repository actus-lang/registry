import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { expectedTag, formatProvenance, formatSourceRecord, parseProvenance, parseSourceRecord } from "../../src/source/index.js";
import { COMMIT, REPOSITORY_URL, provenanceText } from "../fixtures.js";

describe("source record", () => {
  it("is written in the contract form", () => {
    expect(formatSourceRecord({ provider: "github", repositoryId: 555 })).toBe('{"provider":"github","repository_id":555}\n');
  });

  it("is read back", () => {
    expect(parseSourceRecord(encodeUtf8('{"provider":"github","repository_id":555}\n'))).toEqual({
      ok: true,
      value: { provider: "github", repositoryId: 555 },
    });
  });

  it.each([
    ["spaces", '{"provider":"github", "repository_id":555}\n'],
    ["no newline", '{"provider":"github","repository_id":555}'],
    ["key order", '{"repository_id":555,"provider":"github"}\n'],
    ["a string id", '{"provider":"github","repository_id":"555"}\n'],
    ["another provider", '{"provider":"gitlab","repository_id":555}\n'],
    ["an extra key", '{"provider":"github","repository_id":555,"x":1}\n'],
    ["not JSON", "x\n"],
  ])("rejects %s", (_label, text) => {
    expect(parseSourceRecord(encodeUtf8(text)).ok).toBe(false);
  });
});

describe("provenance", () => {
  it("is written as one compact line with the keys in order", () => {
    const text = formatProvenance({ commit: COMMIT, directory: "libs/wire", repository: REPOSITORY_URL, tag: "libs/wire/v1.2.0" });
    expect(text).toBe(`{"commit":"${COMMIT}","directory":"libs/wire","repository":"${REPOSITORY_URL}","tag":"libs/wire/v1.2.0"}\n`);
  });

  it("is read back", () => {
    const result = parseProvenance(encodeUtf8(provenanceText("1.2.0")));
    expect(result).toEqual({ ok: true, value: { commit: COMMIT, directory: "", repository: REPOSITORY_URL, tag: "v1.2.0" } });
  });

  it("names the tag v<version> at the root and <directory>/v<version> below it", () => {
    expect([expectedTag("", "1.0.0"), expectedTag("libs/wire", "1.0.0")]).toEqual(["v1.0.0", "libs/wire/v1.0.0"]);
  });

  it.each([
    ["a directory that climbs", provenanceText("1.0.0").replace('"directory":""', '"directory":"../x"')],
    ["a repository that is not a GitHub URL", provenanceText("1.0.0").replace(REPOSITORY_URL, "https://example.com/work/wire")],
    ["a repository with .git", provenanceText("1.0.0").replace(REPOSITORY_URL, `${REPOSITORY_URL}.git`)],
    ["a non-string value", provenanceText("1.0.0").replace('"directory":""', '"directory":1')],
    ["a missing key", `{"commit":"${COMMIT}","repository":"${REPOSITORY_URL}","tag":"v1.0.0"}\n`],
  ])("rejects %s", (_label, text) => {
    expect(parseProvenance(encodeUtf8(text)).ok).toBe(false);
  });
});
