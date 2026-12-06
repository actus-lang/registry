import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appendSummary, setOutput } from "../../../src/actions/runtime/index.js";
import { TemporaryRoot } from "../disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

/** Reads a file of GITHUB_OUTPUT form the way the runner does: `name=value`, or `name<<DELIMITER` lines `DELIMITER`. */
function parseOutputFile(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  const lines = text.split("\n");
  for (let position = 0; position < lines.length; position += 1) {
    const line = lines[position] ?? "";
    const heredoc = /^([^=<]+)<<(.+)$/.exec(line);
    if (heredoc?.[1] !== undefined && heredoc[2] !== undefined) {
      const end = lines.indexOf(heredoc[2], position + 1);
      result[heredoc[1]] = lines.slice(position + 1, end).join("\n");
      position = end;
    } else if (line.includes("=")) {
      result[line.slice(0, line.indexOf("="))] = line.slice(line.indexOf("=") + 1);
    }
  }
  return result;
}

describe("appendSummary", () => {
  it("appends to the summary file and ends with a newline", async () => {
    const env = { GITHUB_STEP_SUMMARY: root.at("summary.md") };
    await appendSummary(env, "one");
    await appendSummary(env, "two\n");
    expect(await readFile(root.at("summary.md"), "utf8")).toBe("one\ntwo\n");
  });

  it("does nothing outside a runner", async () => {
    await expect(appendSummary({}, "x")).resolves.toBeUndefined();
  });
});

describe("setOutput", () => {
  it("writes a one-line value as name=value", async () => {
    const env = { GITHUB_OUTPUT: root.at("output") };
    await setOutput(env, "passed", "true");
    expect(await readFile(root.at("output"), "utf8")).toBe("passed=true\n");
  });

  it("writes a multi-line value as a heredoc that parses back to the value", async () => {
    const env = { GITHUB_OUTPUT: root.at("output") };
    await setOutput(env, "versions", "work/wire 1.0.0\nwork/wire 1.1.0");
    await setOutput(env, "count", "2");
    const text = await readFile(root.at("output"), "utf8");
    expect(text).toMatch(/^versions<<registry_[0-9a-f-]+\nwork\/wire 1\.0\.0\nwork\/wire 1\.1\.0\nregistry_[0-9a-f-]+\ncount=2\n$/);
    expect(parseOutputFile(text)).toEqual({ versions: "work/wire 1.0.0\nwork/wire 1.1.0", count: "2" });
  });

  it("refuses a name that is not an identifier", async () => {
    await expect(setOutput({ GITHUB_OUTPUT: root.at("output") }, "a=b", "x")).rejects.toThrow("is not an output name");
  });
});
