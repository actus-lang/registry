import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { encodeUtf8 } from "../../src/bytes/index.js";
import { archiveKey, parseRegistryConfig } from "../../src/index/index.js";
import { parseStoresConfig } from "../../src/stores/index.js";

/** A template without its comment lines: the rules are about what the file does, not what it says. */
async function template(path: string): Promise<string> {
  const text = await readFile(new URL(`../../docs/registry-index/${path}`, import.meta.url), "utf8");
  return text.split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n");
}

function versionOf(text: string): string | undefined {
  return /ACTUS_VERSION: "([^"]+)"/.exec(text)?.[1];
}

/** The text of one top-level job of a workflow file. */
function job(text: string, name: string): string {
  const start = text.indexOf(`\n  ${name}:\n`);
  const rest = text.slice(start + 1);
  const next = /\n {2}[a-z-]+:\n/.exec(rest.slice(rest.indexOf("\n") + 1));
  return next === null ? rest : rest.slice(0, rest.indexOf("\n") + 1 + next.index);
}

describe("registry-index templates: data files", () => {
  it("config.json is accepted by the registry and names the compiler", async () => {
    const text = await template("config.json");
    expect(parseRegistryConfig(encodeUtf8(text)).ok).toBe(true);
    expect((JSON.parse(text) as Record<string, unknown>)["compiler"]).toBe("0.5.0");
  });

  it("archives go under the archives/ prefix of the bucket lock, with or without the base URL", async () => {
    const config = parseRegistryConfig(encodeUtf8(await template("config.json")));
    const dl = config.ok ? config.value.dl : "";
    const coordinates = { owner: "work", name: "wire", version: "1.0.0" };
    expect(archiveKey(dl, coordinates)).toBe("archives/work/wire/1.0.0.tar");
    expect(archiveKey(dl, coordinates, "https://packages.actus-lang.org")).toBe("archives/work/wire/1.0.0.tar");
  });

  it("stores.json is accepted and has one R2 store", async () => {
    const stores = parseStoresConfig(encodeUtf8(await template("stores.json")));
    expect(stores.ok && stores.value.map((store) => `${store.name}:${store.kind}`)).toEqual(["r2:s3"]);
  });

  it("the compiler pin of every workflow equals the compiler of config.json", async () => {
    const pinned = (JSON.parse(await template("config.json")) as Record<string, unknown>)["compiler"];
    for (const file of ["verify.yml", "publish.yml"]) expect(versionOf(await template(`workflows/${file}`))).toBe(pinned);
  });
});

describe("registry-index templates: what holds secrets", () => {
  it("verify.yml has no secrets, no write permission and never pull_request_target", async () => {
    const text = await template("workflows/verify.yml");
    expect(text).not.toContain("secrets.");
    expect(text).not.toContain("pull_request_target");
    expect(text).not.toContain("environment:");
    expect(text).toMatch(/\npermissions:\n {2}contents: read\n/);
  });

  it("verify.yml runs in the merge queue too, and does not skip the job there", async () => {
    const text = await template("workflows/verify.yml");
    expect(text).toMatch(/\n {2}merge_group:\n/);
    expect(text).not.toMatch(/\n\s+if: github\.event_name/);
    expect(text).toContain("github.event.merge_group.base_sha");
  });

  it("publish.yml: the rebuild job has no secrets and no environment, the upload job runs in registry-storage", async () => {
    const text = await template("workflows/publish.yml");
    const rebuild = job(text, "rebuild");
    const upload = job(text, "upload");
    expect(rebuild).toContain("actions/rebuild@");
    expect(rebuild).not.toContain("secrets.");
    expect(rebuild).not.toContain("environment:");
    expect(upload).toContain("needs: rebuild");
    expect(upload).toContain("environment: registry-storage");
    expect(upload).toContain("actions/upload@");
    expect(upload).toContain("secrets.R2_ACCESS_KEY_ID");
  });

  it("publish.yml: the upload job installs and runs no actus and no package code", async () => {
    const upload = job(await template("workflows/publish.yml"), "upload");
    expect(upload).not.toContain("actus-lang/actus");
    expect(upload).not.toContain("ACTUS_");
    expect(upload).not.toContain("actions/rebuild@");
    expect(upload).not.toContain("actions/verify@");
    expect(upload).not.toMatch(/\n\s+run:/);
  });

  it("every checkout leaves no credential in the git configuration", async () => {
    for (const file of ["verify.yml", "publish.yml", "copy.yml"]) {
      const text = await template(`workflows/${file}`);
      const checkouts = text.split("actions/checkout@").length - 1;
      expect(text.split("persist-credentials: false").length - 1, file).toBe(checkouts);
    }
  });

  it("copy.yml runs only on main, in registry-storage", async () => {
    const text = await template("workflows/copy.yml");
    expect(text).toContain("if: github.ref == 'refs/heads/main'");
    expect(text).toContain("environment: registry-storage");
  });
});
