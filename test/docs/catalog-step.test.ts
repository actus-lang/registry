import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

/** The text of the upload job of the template, without comment lines. */
async function uploadJob(): Promise<string> {
  const text = await readFile(new URL("../../docs/registry-index/workflows/publish.yml", import.meta.url), "utf8");
  const code = text.split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n");
  return code.slice(code.indexOf("\n  upload:\n"));
}

/** REQ ADR-0144 [S2]: the catalog is written by a step of the job that holds the store keys, after the upload step. */
describe("publish.yml template: the catalog step", () => {
  it("runs in the upload job, after the upload step, with the same keys, and runs no shell", async () => {
    const job = await uploadJob();
    expect(job).toContain("environment: registry-storage");
    const upload = job.indexOf("actions/upload@");
    const catalog = job.indexOf("actions/catalog@");
    expect(upload).toBeGreaterThan(0);
    expect(catalog).toBeGreaterThan(upload);
    expect(job.slice(catalog)).toContain("secrets.R2_ACCESS_KEY_ID");
    expect(job).not.toMatch(/\n\s+run:/);
  });
});
