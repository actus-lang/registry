import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commandData, markdownText, rebuildEnvironment, runAction, workDirectory } from "../../../src/actions/runtime/index.js";
import { TemporaryRoot } from "../disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

function environment(): Record<string, string> {
  return { GITHUB_STEP_SUMMARY: root.at("summary.md"), GITHUB_OUTPUT: root.at("output") };
}

describe("runAction", () => {
  it("returns 0, prints the lines, writes the summary and the outputs for a passed result", async () => {
    const written: string[] = [];
    const code = await runAction(environment(), () => Promise.resolve({ passed: true, summary: "ok", lines: ["one"], outputs: { passed: "true" } }), (text) => written.push(text));
    expect(code).toBe(0);
    expect(written).toEqual(["- one\n"]);
    expect(await readFile(root.at("summary.md"), "utf8")).toBe("ok\n");
    expect(await readFile(root.at("output"), "utf8")).toBe("passed=true\n");
  });

  it("returns 1 for a result that did not pass", async () => {
    const code = await runAction(environment(), () => Promise.resolve({ passed: false, summary: "no", lines: [] }), () => undefined);
    expect(code).toBe(1);
  });

  it("never lets a log line start a workflow command", async () => {
    const written: string[] = [];
    await runAction(environment(), () => Promise.resolve({ passed: false, summary: "", lines: ["::add-mask::x\n::error::y"] }), (text) => written.push(text));
    expect(written).toEqual(["- ::add-mask::x ::error::y\n"]);
  });

  it("turns a thrown error into an ::error:: line, a summary and exit code 1", async () => {
    const written: string[] = [];
    const code = await runAction(environment(), () => Promise.reject(new Error("bad | thing\n100%")), (text) => written.push(text));
    expect(code).toBe(1);
    expect(written).toEqual(["::error::bad | thing%0A100%25\n"]);
    expect(await readFile(root.at("summary.md"), "utf8")).toBe("## The action failed\n\nbad \\| thing 100%\n");
  });
});

describe("text forms", () => {
  it("escapes Markdown and keeps one line", () => {
    expect(markdownText("a | b\n<c> `d` [e]")).toBe("a \\| b \\<c\\> \\`d\\` \\[e\\]");
  });

  it("encodes workflow command data", () => {
    expect(commandData("a%b\r\nc")).toBe("a%25b%0D%0Ac");
  });
});

describe("rebuildEnvironment", () => {
  it("keeps the variables a build needs and drops the tokens and the inputs", () => {
    const kept = rebuildEnvironment({
      PATH: "/usr/bin",
      HOME: "/home/runner",
      "INPUT_GITHUB-TOKEN": "secret",
      GITHUB_TOKEN: "secret",
      ACTIONS_RUNTIME_TOKEN: "secret",
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "secret",
      REGISTRY_STORE_R2_SECRET_ACCESS_KEY: "secret",
    });
    expect(kept).toEqual({ PATH: "/usr/bin", HOME: "/home/runner" });
  });
});

describe("workDirectory", () => {
  it("takes the work-dir input", () => {
    expect(workDirectory({ "INPUT_WORK-DIR": "/w/x" })).toBe("/w/x");
  });

  it("defaults to registry-work in RUNNER_TEMP", () => {
    expect(workDirectory({ RUNNER_TEMP: "/runner/tmp" })).toBe("/runner/tmp/registry-work");
  });
});
