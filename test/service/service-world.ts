import { SignJWT, exportJWK, generateKeyPair } from "jose";
import { MemoryGitHubDirectory } from "../../src/github/index.js";
import { CachedJwks, GITHUB_ACTIONS_ISSUER, GITHUB_ACTIONS_JWKS_URL } from "../../src/service/auth/index.js";
import type { RequestLogEntry, ServiceDependencies } from "../../src/service/dependencies.js";
import type { Env } from "../../src/service/env.js";
import { FakeGitHubAppClient } from "../../src/service/github-app/index.js";
import { MemoryRateLimitStore } from "../../src/service/rate-limit/index.js";
import { handleRequest } from "../../src/service/router.js";
import { MemorySessionStore, hashRegistryToken } from "../../src/service/session/index.js";
import { FakeFetch, type RecordedRequest, jsonResponse } from "../fake-fetch.js";
import { COMMIT, REPOSITORY_ID, USER_ID, githubFor } from "../fixtures.js";

type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

export const NOW = new Date("2026-12-07T12:00:00Z");
export const AUDIENCE = "registry.actus-lang.org";
export const SESSION_TOKEN = "actus_test-token";
export const DAY_MS = 24 * 60 * 60 * 1000;

const STUB_DATABASE = {
  prepare(): never {
    throw new Error("the tests use in-memory stores");
  },
};

export const ENV: Env = {
  DB: STUB_DATABASE,
  GITHUB_APP_ID: "1",
  GITHUB_APP_PRIVATE_KEY: "unused",
  GITHUB_APP_INSTALLATION_ID: "2",
  INDEX_REPOSITORY: "actus-lang/registry-index",
  OIDC_AUDIENCE: AUDIENCE,
};

export interface CallOptions {
  readonly token?: string;
  readonly body?: unknown;
  readonly rawBody?: string;
}

/** Everything a service test needs: the dependencies as fakes, a clock, and a way to call the handler. */
export class ServiceWorld {
  readonly github = new FakeGitHubAppClient();
  readonly sessions = new MemorySessionStore();
  readonly rateLimits = new MemoryRateLimitStore();
  readonly logs: RequestLogEntry[] = [];
  directory: MemoryGitHubDirectory = githubFor("1.0.0");
  now = NOW;
  /** What the fake network answers, besides the key set of GitHub Actions. */
  answer: (request: RecordedRequest) => Response = () => new Response("not found", { status: 404 });
  readonly network: FakeFetch;
  readonly signingKeys: ReturnType<typeof generateKeyPair>;
  private keyIdentifier = "test-key";
  private readonly jwks: CachedJwks;

  constructor() {
    this.signingKeys = generateKeyPair("RS256", { extractable: true });
    this.network = new FakeFetch((request) => (request.url === GITHUB_ACTIONS_JWKS_URL ? this.keySetResponse() : this.answer(request)));
    this.jwks = new CachedJwks(this.network.fetch, () => this.now);
  }

  private keySetResponse(): Response {
    return this.keySetBody === undefined ? new Response("no keys", { status: 500 }) : jsonResponse(this.keySetBody);
  }

  keySetBody: unknown;

  /** Publishes the public key of the test signing pair as the key set of GitHub Actions. */
  async publishKeys(): Promise<void> {
    const { publicKey } = await this.signingKeys;
    this.keySetBody = { keys: [{ ...(await exportJWK(publicKey)), kid: this.keyIdentifier, alg: "RS256", use: "sig" }] };
  }

  dependencies(): ServiceDependencies {
    const now = (): Date => this.now;
    let counter = 0;
    return {
      fetch: this.network.fetch,
      now,
      randomBytes: (length) => new Uint8Array(length).fill((counter += 1)),
      sessions: this.sessions,
      rateLimits: this.rateLimits,
      jwks: this.jwks,
      github: this.github,
      directory: this.directory,
      log: (entry) => this.logs.push(entry),
    };
  }

  async call(method: string, path: string, options: CallOptions = {}): Promise<Response> {
    const headers: Record<string, string> = {};
    if (options.token !== undefined) headers["authorization"] = `Bearer ${options.token}`;
    const body = options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body));
    const request = new Request(`https://registry.actus-lang.org${path}`, { method, headers, ...(body === undefined ? {} : { body }) });
    return handleRequest(request, ENV, this.dependencies());
  }

  /** Stores a session for `accountId` and returns its token. */
  async signIn(accountId: number = USER_ID, lifetimeMs: number = DAY_MS): Promise<string> {
    const createdAt = this.now.getTime();
    await this.sessions.put(await hashRegistryToken(SESSION_TOKEN), { accountId, createdAt, expiresAt: createdAt + lifetimeMs });
    return SESSION_TOKEN;
  }

  /** A GitHub Actions token signed with the test key; `overrides` replace claims, `null` removes one. */
  async workflowToken(overrides: Record<string, unknown> = {}, signWith?: SigningKey): Promise<string> {
    const claims: Record<string, unknown> = {
      repository_id: String(REPOSITORY_ID),
      repository_owner_id: String(USER_ID),
      sha: COMMIT,
      actor_id: "99",
      ...overrides,
    };
    const issuedAt = Math.floor(this.now.getTime() / 1000);
    const token = new SignJWT({ ...claims })
      .setProtectedHeader({ alg: "RS256", kid: this.keyIdentifier })
      .setIssuedAt(issuedAt)
      .setExpirationTime(typeof claims["exp"] === "number" ? claims["exp"] : issuedAt + 300);
    if (claims["iss"] === undefined) token.setIssuer(GITHUB_ACTIONS_ISSUER);
    if (claims["aud"] === undefined) token.setAudience(AUDIENCE);
    return token.sign(signWith ?? (await this.signingKeys).privateKey);
  }
}
