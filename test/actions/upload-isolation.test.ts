import { build } from "esbuild";
import { describe, expect, it } from "vitest";

/** The files and the Node modules that an entry point pulls into its bundle. */
async function bundledInputs(entry: string): Promise<{ sources: string[]; nodeModules: string[] }> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const inputs = Object.entries(result.metafile.inputs);
  return {
    sources: inputs.map(([path]) => path),
    nodeModules: inputs.flatMap(([, input]) => input.imports.filter((entryImport) => entryImport.external).map((entryImport) => entryImport.path)),
  };
}

describe("the upload action holds the store keys", () => {
  it("bundles no package code runner: no rebuild, no verify, no GitHub client, no child process", async () => {
    const { sources, nodeModules } = await bundledInputs("src/actions/upload/main.ts");
    const forbidden = sources.filter((path) => /^src\/(rebuild|verify|github|actions\/(verify|rebuild|copy))\//.test(path));
    expect(forbidden).toEqual([]);
    expect(nodeModules.filter((name) => name.includes("child_process"))).toEqual([]);
  });

  it("the check can see a child process: the rebuild action does bundle one", async () => {
    const { nodeModules } = await bundledInputs("src/actions/rebuild/main.ts");
    expect(nodeModules).toContain("node:child_process");
  });
});

describe("the catalog action holds the store keys too", () => {
  it("bundles no package code runner and reads no archive: no rebuild, no verify, no GitHub client, no child process", async () => {
    const { sources, nodeModules } = await bundledInputs("src/actions/catalog/main.ts");
    const forbidden = sources.filter((path) => /^src\/(rebuild|verify|github|upload|copy|actions\/(verify|rebuild|copy|upload))\//.test(path));
    expect(forbidden).toEqual([]);
    expect(nodeModules.filter((name) => name.includes("child_process"))).toEqual([]);
  });
});
