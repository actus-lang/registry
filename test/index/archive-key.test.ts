import { describe, expect, it } from "vitest";
import { archiveKey } from "../../src/index/index.js";

const WIRE = { owner: "work", name: "wire", version: "1.0.0" };

describe("archiveKey", () => {
  it("takes the path of the URL when no base is given", () => {
    expect(archiveKey("https://packages.example.com/{owner}/{name}/{version}.tar", WIRE)).toBe("work/wire/1.0.0.tar");
  });

  it("takes the path below the base URL when the URL is below it", () => {
    const dl = "https://example.com/registry/archives/{owner}/{name}/{version}.tar";
    expect(archiveKey(dl, WIRE, "https://example.com/registry/")).toBe("archives/work/wire/1.0.0.tar");
  });

  it("takes the path of the URL when it is not below the base", () => {
    expect(archiveKey("https://cdn.example.com/a/{owner}-{name}-{version}.tar", WIRE, "https://example.com")).toBe("a/work-wire-1.0.0.tar");
  });

  it("drops empty and .. segments", () => {
    expect(archiveKey("https://h.example.com/../x//{owner}/{name}/{version}.tar", WIRE)).toBe("x/work/wire/1.0.0.tar");
  });

  it("works with a file:// URL below a file:// base", () => {
    expect(archiveKey("file:///r/archives/{owner}/{name}/{version}.tar", WIRE, "file:///r")).toBe("archives/work/wire/1.0.0.tar");
  });
});
