import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { packageDirectory, publishFromEnvironment } from "../../src/actions/publish/environment.js";
import { requestWorkflowToken } from "../../src/actions/publish/oidc-token.js";
import { type PublishActionOptions, runPublishAction } from "../../src/actions/publish/run.js";
import type { ProcessCommand, ProcessRunner } from "../../src/rebuild/index.js";
import { FakeFetch, type RecordedRequest, jsonResponse } from "../fake-fetch.js";
import { indexLineText, provenanceText } from "../fixtures.js";
import { TemporaryRoot } from "./disk.js";

const root = new TemporaryRoot();
beforeEach(() => root.create());
afterEach(() => root.remove());

const SERVICE = "https://registry.example";
const CONFIG_URL = "https://packages.example/config.json";
const JWT = "header.payload.signature";
const REQUEST_TOKEN = "request-token-secret";
const OIDC_ENV = { ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.example/id?api=1", ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN };

/** Answers like `actus publish --package --out` does: the index file and the provenance of 1.0.0. */
class FakeActus implements ProcessRunner {
  readonly commands: ProcessCommand[] = [];
  failure: string | undefined;
  /** What `actus --version` prints. */
  versionOutput = "actus 0.5.1\n";

  async run(command: ProcessCommand): Promise<string> {
    this.commands.push(command);
    if (command.args[0] === "--version") return this.versionOutput;
    if (this.failure !== undefined) throw new Error(`actus publish failed: ${this.failure}`);
    const output = command.args[command.args.indexOf("--out") + 1] ?? "";
    await mkdir(join(output, "index/work"), { recursive: true });
    await mkdir(join(output, "provenance/work/wire"), { recursive: true });
    await writeFile(join(output, "index/work/wire"), `${indexLineText("0.9.0")}\n${indexLineText("1.0.0")}\n`);
    await writeFile(join(output, "provenance/work/wire/1.0.0.json"), provenanceText("1.0.0"));
    return "";
  }
}

interface Harness {
  readonly actus: FakeActus;
  readonly network: FakeFetch;
  readonly masked: string[];
  readonly options: PublishActionOptions;
  clock: number;
  /** The answer for the registry's config.json. */
  config: Response;
}

/** `statuses` are the answers of the status endpoint, one per poll; the last one repeats. */
function harness(statuses: Response[], post: Response = jsonResponse({ id: 7, url: "https://github.com/actus-lang/registry-index/pull/7" }, 202)): Harness {
  const actus = new FakeActus();
  const masked: string[] = [];
  let poll = 0;
  const network = new FakeFetch((request: RecordedRequest) => {
    if (request.url === CONFIG_URL) return state.config.clone();
    if (request.url.startsWith("https://token.actions.example/")) return jsonResponse({ value: JWT });
    if (request.method === "POST") return post;
    const answer = statuses[Math.min(poll, statuses.length - 1)] ?? new Response("none", { status: 500 });
    poll += 1;
    return answer.clone();
  });
  const state: Harness = {
    actus,
    network,
    masked,
    clock: 0,
    config: jsonResponse({ dl: "https://packages.example/{owner}/{name}/{version}.tar" }),
    options: {
      package: "work/wire",
      service: SERVICE,
      actusBinary: "/opt/actus",
      workingDirectory: "/work/package",
      registryConfigUrl: CONFIG_URL,
      temporaryRoot: root.path,
      childEnvironment: { PATH: "/usr/bin" },
      wait: true,
      runner: actus,
      fetch: network.fetch,
      requestToken: () => requestWorkflowToken(OIDC_ENV, network.fetch, (secret) => masked.push(secret)),
      sleep: (milliseconds) => {
        state.clock += milliseconds;
        return Promise.resolve();
      },
      now: () => state.clock,
      pollIntervalMilliseconds: 1000,
      timeoutMilliseconds: 5000,
    },
  };
  return state;
}

const published = (): Response => jsonResponse({ state: "published", url: "https://packages.example/archives/work/wire/1.0.0.tar", findings: [] });
const running = (state = "checking"): Response => jsonResponse({ state, url: "https://github.com/actus-lang/registry-index/pull/7", findings: [] });

describe("the publish action compiler check", () => {
  const named = (compiler: string): Response => jsonResponse({ dl: "https://packages.example/{owner}/{name}/{version}.tar", compiler });
  const message = (compiler: string, version: string): string =>
    `the registry builds with Actus ${compiler}; this workflow runs Actus ${version}; install Actus ${compiler} (config.json of ${CONFIG_URL} names it)`;

  it("fails at once, before actus publish and the service, when the versions differ", async () => {
    const world = harness([published()]);
    world.config = named("0.5.0");
    await expect(runPublishAction(world.options)).rejects.toThrow(message("0.5.0", "0.5.1"));
    expect(world.actus.commands.map((command) => command.args[0])).toEqual(["--version"]);
    expect(world.network.requests.some((request) => request.method === "POST")).toBe(false);
  });

  it("publishes when the version of actus is the one the registry names", async () => {
    const world = harness([published()]);
    world.config = named("0.5.1");
    const result = await runPublishAction(world.options);
    expect(result.passed).toBe(true);
    expect(world.actus.commands.map((command) => command.args[0])).toEqual(["--version", "publish"]);
  });

  it("does not check when config.json has no compiler field", async () => {
    const world = harness([published()]);
    await runPublishAction(world.options);
    expect(world.actus.commands.map((command) => command.args[0])).toEqual(["publish"]);
  });
});

describe("the publish action", () => {
  it("runs actus without a shell in the working directory, sends the publication and reports published", async () => {
    const world = harness([running(), running("merging"), published()]);
    const result = await runPublishAction(world.options);
    expect(result.passed).toBe(true);
    expect(result.outputs).toEqual({ id: "7", state: "published", url: "https://packages.example/archives/work/wire/1.0.0.tar" });
    expect(result.summary).toContain("## Published work/wire 1.0.0");
    const command = world.actus.commands[0];
    expect(command?.file).toBe("/opt/actus");
    expect(command?.args.slice(0, 3)).toEqual(["publish", "--package", "work/wire"]);
    expect(command?.cwd).toBe("/work/package");
    expect(command?.env).toEqual({ PATH: "/usr/bin" });
  });

  it("posts the last index line and the provenance with the bearer token, and polls the status address", async () => {
    const world = harness([published()]);
    await runPublishAction(world.options);
    const post = world.network.requests.find((request) => request.method === "POST");
    expect(post?.url).toBe(`${SERVICE}/v1/publications`);
    expect(post?.headers.get("authorization")).toBe(`Bearer ${JWT}`);
    expect(JSON.parse(new TextDecoder().decode(post?.body))).toEqual({ index_line: indexLineText("1.0.0"), provenance: provenanceText("1.0.0") });
    expect(world.network.requests.at(-1)?.url).toBe(`${SERVICE}/v1/publications/7`);
  });

  it("asks GitHub for the token with the audience of the registry and masks both tokens", async () => {
    const world = harness([published()]);
    await runPublishAction(world.options);
    const tokenRequest = world.network.requests.find((request) => request.url.startsWith("https://token.actions.example/"));
    expect(tokenRequest?.url).toBe("https://token.actions.example/id?api=1&audience=registry.actus-lang.org");
    expect(tokenRequest?.headers.get("authorization")).toBe(`Bearer ${REQUEST_TOKEN}`);
    expect(world.masked).toEqual([REQUEST_TOKEN, JWT]);
  });

  it("never puts a token in the summary, the lines or the outputs", async () => {
    const world = harness([published()]);
    const result = await runPublishAction(world.options);
    const everything = JSON.stringify(result);
    expect(everything).not.toContain(JWT);
    expect(everything).not.toContain(REQUEST_TOKEN);
  });

  it("removes its temporary output directory", async () => {
    const world = harness([published()]);
    await runPublishAction(world.options);
    expect(await readdir(root.path)).toEqual([]);
  });

  it("does not wait when wait is false, and passes as accepted", async () => {
    const world = harness([]);
    const result = await runPublishAction({ ...world.options, wait: false });
    expect(result.passed).toBe(true);
    expect(result.outputs).toEqual({ id: "7", state: "accepted", url: "https://github.com/actus-lang/registry-index/pull/7" });
    expect(world.network.requests.filter((request) => request.method === "GET" && request.url.startsWith(SERVICE))).toEqual([]);
  });
});

describe("the publish action: refusals", () => {
  it("fails with each finding of a refused publication", async () => {
    const refused = jsonResponse({
      state: "refused",
      url: "https://github.com/actus-lang/registry-index/pull/7",
      findings: [{ code: "REBUILD_MISMATCH", message: "checksum | differs" }],
    });
    const result = await runPublishAction(harness([running(), refused]).options);
    expect(result.passed).toBe(false);
    expect(result.summary).toContain("refused");
    expect(result.summary).toContain("| `REBUILD_MISMATCH` | checksum \\| differs |");
    expect(result.lines).toContain("REBUILD_MISMATCH: checksum | differs");
  });

  it("fails for a failed publication", async () => {
    const result = await runPublishAction(harness([jsonResponse({ state: "failed", url: "u", findings: [] })]).options);
    expect(result.passed).toBe(false);
    expect(result.outputs?.["state"]).toBe("failed");
  });

  it("fails when the time is up, naming the pull request, after a bounded number of polls", async () => {
    const world = harness([running()]);
    const result = await runPublishAction(world.options);
    expect(result.passed).toBe(false);
    expect(result.lines[0]).toContain("still not published");
    expect(result.lines[0]).toContain("pull/7");
    expect(world.network.requests.filter((request) => request.url === `${SERVICE}/v1/publications/7`)).toHaveLength(5);
  });

  it("throws the service's reason when it refuses the publication", async () => {
    const world = harness([], jsonResponse({ error: { code: "PUBLISHER_NOT_ALLOWED", message: "no" } }, 403));
    await expect(runPublishAction(world.options)).rejects.toThrow("PUBLISHER_NOT_ALLOWED: no");
  });

  it("throws when actus publish fails, before any token request or call to the service", async () => {
    const world = harness([published()]);
    world.actus.failure = "tests failed";
    await expect(runPublishAction(world.options)).rejects.toThrow("tests failed");
    expect(world.network.requests.map((request) => request.url)).toEqual([CONFIG_URL]);
  });

  it("throws after repeated failures of the status request", async () => {
    const world = harness([jsonResponse({ error: { code: "INTERNAL", message: "boom" } }, 500)]);
    await expect(runPublishAction(world.options)).rejects.toThrow("INTERNAL: boom");
  });

  it("refuses a package that is not <owner>/<name> before running anything", async () => {
    const world = harness([published()]);
    for (const bad of ["wire", "work/wire/x", "../x/y", "Work/wire"]) {
      await expect(runPublishAction({ ...world.options, package: bad }), bad).rejects.toThrow("not a package");
    }
    expect(world.actus.commands).toEqual([]);
  });
});

describe("the OpenID Connect token", () => {
  it("fails with a message about id-token: write when the runner gave no request address", async () => {
    await expect(requestWorkflowToken({}, fetch, () => undefined)).rejects.toThrow("id-token: write");
  });

  it("fails with the same hint when GitHub refuses the request", async () => {
    const fake = new FakeFetch(() => jsonResponse({}, 403));
    await expect(requestWorkflowToken(OIDC_ENV, fake.fetch, () => undefined)).rejects.toThrow("id-token: write");
  });
});

describe("publishFromEnvironment", () => {
  it("needs an https service", async () => {
    await expect(publishFromEnvironment({ INPUT_PACKAGE: "work/wire", INPUT_SERVICE: "http://registry.example" })).rejects.toThrow("https");
  });

  it("needs wait to be true or false", async () => {
    await expect(publishFromEnvironment({ INPUT_PACKAGE: "work/wire", INPUT_WAIT: "yes" })).rejects.toThrow('"wait"');
  });

  it("refuses a directory that is absolute or has a .. segment", async () => {
    for (const directory of ["/etc", "../x", "a/../../x", "a/.."]) {
      await expect(publishFromEnvironment({ INPUT_PACKAGE: "work/wire", INPUT_DIRECTORY: directory }), directory).rejects.toThrow('"directory"');
    }
  });

  it("resolves the directory below the workspace, and the root when it is empty", () => {
    expect(packageDirectory({ INPUT_DIRECTORY: "libs/wire" }, "/ws")).toBe("/ws/libs/wire");
    expect(packageDirectory({}, "/ws")).toBe("/ws");
  });

  it("needs the package input", async () => {
    await expect(publishFromEnvironment({})).rejects.toThrow('"package"');
  });
});
