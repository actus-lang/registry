import { describe, expect, it } from "vitest";
import { encodeUtf8, sha256Checksum } from "../../src/bytes/index.js";

describe("sha256Checksum", () => {
  it("writes sha256: and 64 lower case hex digits", () => {
    expect(sha256Checksum(encodeUtf8("abc"))).toBe("sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
