import type { GitHubDirectory } from "../github/index.js";
import type { JwksSource } from "./auth/jwks-cache.js";
import type { GitHubAppClient } from "./github-app/client.js";
import type { RateLimitStore } from "./rate-limit/store.js";
import type { SessionStore } from "./session/store.js";

/** One structured log line per request (ADR-0143 [P15]). It never holds a token. */
export interface RequestLogEntry {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  /** `ok` or the stable error code. */
  readonly outcome: string;
  readonly accountId?: number;
  readonly package?: string;
  readonly version?: string;
}

/** Everything the handlers reach outside the request: the network, the clock, randomness and the stores. */
export interface ServiceDependencies {
  readonly fetch: typeof fetch;
  readonly now: () => Date;
  readonly randomBytes: (length: number) => Uint8Array;
  readonly sessions: SessionStore;
  readonly rateLimits: RateLimitStore;
  readonly jwks: JwksSource;
  /** The index repository as the registry GitHub App. */
  readonly github: GitHubAppClient;
  /** Account and repository lookups for a first publication. */
  readonly directory: GitHubDirectory;
  readonly log: (entry: RequestLogEntry) => void;
}
