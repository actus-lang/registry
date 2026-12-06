import { describe, expect, it } from "vitest";
import { isChecksum, isNumericId, isOwnerName, isPackageName, isVersion, parseRepositoryUrl } from "../../src/index/index.js";

describe("owner names", () => {
  it.each(["work", "a", "my-org", "a1-b2", "a".repeat(39)])("accepts %s", (name) => {
    expect(isOwnerName(name)).toBe(true);
  });
  it.each(["", "-a", "a-", "a--b", "Work", "a_b", "a".repeat(40)])("rejects %s", (name) => {
    expect(isOwnerName(name)).toBe(false);
  });
});

describe("package names", () => {
  it.each(["wire", "w1_x", "a".repeat(64)])("accepts %s", (name) => {
    expect(isPackageName(name)).toBe(true);
  });
  it.each(["", "1wire", "_wire", "Wire", "wi-re", "a".repeat(65)])("rejects %s", (name) => {
    expect(isPackageName(name)).toBe(false);
  });
});

describe("versions", () => {
  it.each(["0.0.0", "1.2.3", "1.0.0-alpha.1", "1.0.0-0.3.7", "10.20.30"])("accepts %s", (version) => {
    expect(isVersion(version)).toBe(true);
  });
  it.each(["1.2", "01.2.3", "1.2.3+build", "1.2.3-", "v1.2.3", "1.2.3-01"])("rejects %s", (version) => {
    expect(isVersion(version)).toBe(false);
  });
});

describe("checksums and ids", () => {
  it("accepts sha256: and 64 hex digits", () => {
    expect(isChecksum(`sha256:${"a".repeat(64)}`)).toBe(true);
  });
  it.each([`sha256:${"A".repeat(64)}`, `sha256:${"a".repeat(63)}`, `md5:${"a".repeat(64)}`])("rejects %s", (text) => {
    expect(isChecksum(text)).toBe(false);
  });
  it("accepts a positive safe integer as an id", () => {
    expect(isNumericId(1234567)).toBe(true);
  });
  it.each([0, -1, 1.5, "7", Number.MAX_SAFE_INTEGER + 1, null])("rejects %s as an id", (value) => {
    expect(isNumericId(value)).toBe(false);
  });
});

describe("repository URLs (REQ-PKG-0073)", () => {
  it("accepts https://github.com/<account>/<repository>", () => {
    expect(parseRepositoryUrl("https://github.com/work/wire.rs")).toEqual({
      ok: true,
      value: { account: "work", repository: "wire.rs" },
    });
  });
  it.each([
    "http://github.com/work/wire",
    "https://github.com/work/wire/",
    "https://github.com/work/wire.git",
    "https://github.com/work/wire?x=1",
    "https://github.com/work/wire#x",
    "https://github.com/work",
    "https://github.com/work/wire/extra",
    "https://github.com/-work/wire",
    "https://github.com/wo--rk/wire",
    "https://github.com/work/..",
    "https://gitlab.com/work/wire",
  ])("rejects %s", (url) => {
    expect(parseRepositoryUrl(url).ok).toBe(false);
  });
});
