import { decodeJwt, decodeProtectedHeader, exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import { decodeUtf8 } from "../../../src/bytes/index.js";
import { AutoMergeNotEnabledError, HttpGitHubAppClient, InstallationTokenProvider } from "../../../src/service/github-app/index.js";
import { FakeFetch, type RecordedRequest, jsonResponse } from "../../fake-fetch.js";

const NOW = new Date("2026-12-07T12:00:00Z");
const REPOSITORY = "actus-lang/registry-index";
const MAIN = "m".repeat(40);

interface Setup {
  readonly client: HttpGitHubAppClient;
  readonly network: FakeFetch;
  readonly publicKey: Awaited<ReturnType<typeof generateKeyPair>>["publicKey"];
}

async function setup(route: (request: RecordedRequest) => Response | undefined): Promise<Setup> {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const network = new FakeFetch((request) => {
    if (request.url === "https://api.github.com/app/installations/2/access_tokens") {
      return jsonResponse({ token: "ghs_installation", expires_at: "2026-12-07T13:00:00Z" }, 201);
    }
    return route(request) ?? new Response("unexpected", { status: 500 });
  });
  const tokens = new InstallationTokenProvider({
    appId: "1",
    privateKeyPem: await exportPKCS8(privateKey),
    installationId: "2",
    fetch: network.fetch,
    now: () => NOW,
  });
  return { client: new HttpGitHubAppClient(REPOSITORY, network.fetch, tokens), network, publicKey };
}

function bodyOf(request: RecordedRequest): Record<string, unknown> {
  return JSON.parse(decodeUtf8(request.body ?? new Uint8Array(0)) ?? "") as Record<string, unknown>;
}

const NEW_PULL_REQUEST = {
  branch: "publish/work-wire-1.0.0",
  title: "feat: publish work/wire 1.0.0",
  body: "body\n\nPublisher: github:1",
  files: [
    { path: "index/work/wire", content: "line\n" },
    { path: "owners/work", content: "wire\n" },
  ],
};

function writeRoutes(overrides: Record<string, () => Response> = {}): (request: RecordedRequest) => Response | undefined {
  const base = `https://api.github.com/repos/${REPOSITORY}`;
  const routes: Record<string, () => Response> = {
    [`GET ${base}/git/ref/heads/main`]: () => jsonResponse({ object: { sha: MAIN } }),
    [`GET ${base}/git/commits/${MAIN}`]: () => jsonResponse({ tree: { sha: "t".repeat(40) } }),
    [`POST ${base}/git/trees`]: () => jsonResponse({ sha: "n".repeat(40) }, 201),
    [`POST ${base}/git/commits`]: () => jsonResponse({ sha: "c".repeat(40) }, 201),
    [`POST ${base}/git/refs`]: () => jsonResponse({}, 201),
    [`POST ${base}/pulls`]: () => jsonResponse({ number: 7, html_url: `https://github.com/${REPOSITORY}/pull/7`, node_id: "PR_node" }, 201),
    "POST https://api.github.com/graphql": () => jsonResponse({ data: { enablePullRequestAutoMerge: { clientMutationId: null } } }),
    ...overrides,
  };
  return (request) => routes[`${request.method} ${request.url}`]?.();
}

describe("InstallationTokenProvider", () => {
  it("signs an App JWT with RS256 for the App id and trades it for an installation token, once", async () => {
    const { client, network, publicKey } = await setup(() => jsonResponse({ check_runs: [] }));
    await client.getCheckRun("c".repeat(40), "verify");
    await client.getCheckRun("c".repeat(40), "verify");
    const tokenRequests = network.requests.filter((request) => request.url.endsWith("/access_tokens"));
    expect(tokenRequests).toHaveLength(1);
    const jwt = (tokenRequests[0]?.headers.get("authorization") ?? "").slice("Bearer ".length);
    expect(decodeProtectedHeader(jwt).alg).toBe("RS256");
    const claims = decodeJwt(jwt);
    expect(claims.iss).toBe("1");
    const lifetime = (claims.exp ?? 0) - (claims.iat ?? 0);
    expect(lifetime).toBeLessThanOrEqual(10 * 60);
    expect((await jwtVerify(jwt, publicKey, { currentDate: NOW })).payload.iss).toBe("1");
    const other = network.requests.find((request) => request.url.includes("/check-runs"));
    expect(other?.headers.get("authorization")).toBe("Bearer ghs_installation");
  });
});

describe("createPullRequest", () => {
  it("commits the files on top of main, opens the pull request and turns on squash auto-merge", async () => {
    const { client, network } = await setup(writeRoutes());
    const created = await client.createPullRequest(NEW_PULL_REQUEST);
    expect(created).toEqual({ number: 7, url: `https://github.com/${REPOSITORY}/pull/7` });
    const calls = network.requests.filter((request) => !request.url.endsWith("/access_tokens"));
    expect(calls.map((request) => `${request.method} ${request.url.replace("https://api.github.com", "")}`)).toEqual([
      `GET /repos/${REPOSITORY}/git/ref/heads/main`,
      `GET /repos/${REPOSITORY}/git/commits/${MAIN}`,
      `POST /repos/${REPOSITORY}/git/trees`,
      `POST /repos/${REPOSITORY}/git/commits`,
      `POST /repos/${REPOSITORY}/git/refs`,
      `POST /repos/${REPOSITORY}/pulls`,
      "POST /graphql",
    ]);
    expect(bodyOf(calls[2]!)).toEqual({
      base_tree: "t".repeat(40),
      tree: [
        { path: "index/work/wire", mode: "100644", type: "blob", content: "line\n" },
        { path: "owners/work", mode: "100644", type: "blob", content: "wire\n" },
      ],
    });
    expect(bodyOf(calls[3]!)).toEqual({ message: NEW_PULL_REQUEST.title, tree: "n".repeat(40), parents: [MAIN] });
    expect(bodyOf(calls[4]!)).toEqual({ ref: "refs/heads/publish/work-wire-1.0.0", sha: "c".repeat(40) });
    expect(bodyOf(calls[5]!)).toEqual({ title: NEW_PULL_REQUEST.title, head: NEW_PULL_REQUEST.branch, base: "main", body: NEW_PULL_REQUEST.body });
    const mutation = bodyOf(calls[6]!);
    expect(mutation["variables"]).toEqual({ pullRequestId: "PR_node" });
    expect(String(mutation["query"])).toContain("enablePullRequestAutoMerge");
    expect(String(mutation["query"])).toContain("SQUASH");
  });

  it("moves a branch left over from a closed pull request", async () => {
    const base = `https://api.github.com/repos/${REPOSITORY}`;
    const { client, network } = await setup(
      writeRoutes({
        [`POST ${base}/git/refs`]: () => jsonResponse({ message: "Reference already exists" }, 422),
        [`PATCH ${base}/git/refs/heads/publish/work-wire-1.0.0`]: () => jsonResponse({}),
      }),
    );
    await client.createPullRequest(NEW_PULL_REQUEST);
    const patch = network.requests.find((request) => request.method === "PATCH");
    expect(bodyOf(patch!)).toEqual({ sha: "c".repeat(40), force: true });
  });

  it("reports the opened pull request when auto-merge cannot be turned on", async () => {
    const { client } = await setup(writeRoutes({ "POST https://api.github.com/graphql": () => jsonResponse({ errors: [{ message: "Pull request is not mergeable" }] }) }));
    const failure = await client.createPullRequest(NEW_PULL_REQUEST).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AutoMergeNotEnabledError);
    expect((failure as AutoMergeNotEnabledError).pullRequest.number).toBe(7);
    expect((failure as Error).message).toContain("Pull request is not mergeable");
  });

  it("throws when GitHub refuses a step, without opening a pull request", async () => {
    const base = `https://api.github.com/repos/${REPOSITORY}`;
    const { client, network } = await setup(writeRoutes({ [`POST ${base}/git/trees`]: () => new Response("forbidden", { status: 403 }) }));
    await expect(client.createPullRequest(NEW_PULL_REQUEST)).rejects.toThrow("status 403");
    expect(network.requests.some((request) => request.url.endsWith("/pulls"))).toBe(false);
  });
});

describe("reads", () => {
  it("reads a file of main as raw text, and a missing file as undefined", async () => {
    const { client, network } = await setup((request) => {
      if (request.url.includes("/contents/index/work/wire")) return new Response("line\n");
      return new Response("not found", { status: 404 });
    });
    expect(decodeUtf8((await client.readFile("index/work/wire")) ?? new Uint8Array(0))).toBe("line\n");
    expect(await client.readFile("index/work/none")).toBeUndefined();
    const read = network.requests.find((request) => request.url.includes("/contents/index/work/wire"));
    expect(read?.url).toBe(`https://api.github.com/repos/${REPOSITORY}/contents/index/work/wire?ref=main`);
    expect(read?.headers.get("accept")).toBe("application/vnd.github.raw+json");
  });

  it("asks for an open pull request of the branch", async () => {
    const { client, network } = await setup((request) => (request.url.includes("/pulls?") ? jsonResponse([{ number: 3 }]) : undefined));
    expect(await client.hasOpenPullRequest("publish/work-wire-1.0.0")).toBe(true);
    const asked = network.requests.find((request) => request.url.includes("/pulls?"));
    expect(new URL(asked?.url ?? "").searchParams.get("head")).toBe("actus-lang:publish/work-wire-1.0.0");
    const none = await setup(() => jsonResponse([]));
    expect(await none.client.hasOpenPullRequest("publish/x-y-1.0.0")).toBe(false);
  });

  it("reads a pull request with its merge commit only when merged", async () => {
    const pull = { html_url: "u", title: "t", state: "closed", merged: true, merge_commit_sha: "9".repeat(40), head: { ref: "publish/a", sha: "8".repeat(40) } };
    const merged = await setup(() => jsonResponse(pull));
    expect(await merged.client.getPullRequest(5)).toMatchObject({ number: 5, state: "closed", merged: true, mergeCommit: "9".repeat(40), headRef: "publish/a", headSha: "8".repeat(40) });
    const open = await setup(() => jsonResponse({ ...pull, state: "open", merged: false }));
    expect((await open.client.getPullRequest(5))?.mergeCommit).toBeUndefined();
    const missing = await setup(() => new Response("no", { status: 404 }));
    expect(await missing.client.getPullRequest(5)).toBeUndefined();
  });

  it("reads the check run verify of a commit with the messages of its failure annotations", async () => {
    const { client } = await setup((request) => {
      if (request.url.includes("/check-runs?")) return jsonResponse({ check_runs: [{ id: 11, status: "completed", conclusion: "failure" }] });
      if (request.url.includes("/check-runs/11/annotations")) {
        return jsonResponse([
          { annotation_level: "failure", message: "TAG_MOVED: moved" },
          { annotation_level: "notice", message: "just a note" },
        ]);
      }
      return undefined;
    });
    expect(await client.getCheckRun("c".repeat(40), "verify")).toEqual({ status: "completed", conclusion: "failure", annotations: ["TAG_MOVED: moved"] });
  });

  it("reads a check run that has not finished without its annotations, and none when there is no run", async () => {
    const running = await setup(() => jsonResponse({ check_runs: [{ id: 11, status: "in_progress", conclusion: null }] }));
    expect(await running.client.getCheckRun("c".repeat(40), "verify")).toEqual({ status: "in_progress", annotations: [] });
    const none = await setup(() => jsonResponse({ check_runs: [] }));
    expect(await none.client.getCheckRun("c".repeat(40), "verify")).toBeUndefined();
  });

  it("finds the workflow run named publish among the runs of a commit", async () => {
    const { client } = await setup(() =>
      jsonResponse({ workflow_runs: [{ name: "verify", status: "completed", conclusion: "success" }, { name: "publish", status: "completed", conclusion: "failure" }] }),
    );
    expect(await client.getWorkflowRun("c".repeat(40), "publish")).toEqual({ status: "completed", conclusion: "failure" });
    expect(await client.getWorkflowRun("c".repeat(40), "other")).toBeUndefined();
  });
});
