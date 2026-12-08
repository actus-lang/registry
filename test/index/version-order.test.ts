import { describe, expect, it } from "vitest";
import { compareVersions, isPreRelease } from "../../src/index/index.js";

/** REQ ADR-0144 [S3]: versions are ordered as Semantic Versioning 2.0 orders them. */
describe("compareVersions", () => {
  it("orders the example chain of the Semantic Versioning specification", () => {
    const ordered = ["1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0"];
    const shuffled = [...ordered].reverse();
    expect(shuffled.sort(compareVersions)).toEqual(ordered);
  });

  it("compares the numbers by value, not as text", () => {
    expect(compareVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
    expect(compareVersions("1.2.10", "1.2.9")).toBeGreaterThan(0);
    expect(compareVersions("2.0.0", "10.0.0")).toBeLessThan(0);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("compares numbers that are larger than a double exactly", () => {
    expect(compareVersions("1.0.99999999999999999999", "1.0.99999999999999999998")).toBeGreaterThan(0);
  });

  it("ranks a release above its own pre-release and a pre-release of the next below it", () => {
    expect(compareVersions("1.0.0", "1.0.0-rc.1")).toBeGreaterThan(0);
    expect(compareVersions("1.0.1-alpha", "1.0.0")).toBeGreaterThan(0);
  });

  it("names a pre-release", () => {
    expect([isPreRelease("1.0.0-rc.1"), isPreRelease("1.0.0")]).toEqual([true, false]);
  });
});
