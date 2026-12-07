import { HttpGitHubDirectory } from "../github/index.js";
import { CachedJwks } from "./auth/jwks-cache.js";
import type { ServiceDependencies } from "./dependencies.js";
import type { Env } from "./env.js";
import { HttpGitHubAppClient } from "./github-app/http-client.js";
import { InstallationTokenProvider } from "./github-app/installation-token.js";
import { D1RateLimitStore } from "./rate-limit/d1-store.js";
import { D1SessionStore } from "./session/d1-store.js";

/** A `fetch` that sends the installation token on every request, for the anonymous-looking directory lookups. */
function withToken(fetchImpl: typeof fetch, tokens: InstallationTokenProvider): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${await tokens.token()}`);
    return fetchImpl(input, { ...init, headers });
  };
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** The dependencies of the deployed Worker: D1 stores, the GitHub App, the GitHub Actions keys and the console log. */
export function createDependencies(env: Env, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): ServiceDependencies {
  const now = (): Date => new Date();
  const tokens = new InstallationTokenProvider({
    appId: env.GITHUB_APP_ID,
    privateKeyPem: env.GITHUB_APP_PRIVATE_KEY,
    installationId: env.GITHUB_APP_INSTALLATION_ID,
    fetch: fetchImpl,
    now,
  });
  return {
    fetch: fetchImpl,
    now,
    randomBytes,
    sessions: new D1SessionStore(env.DB),
    rateLimits: new D1RateLimitStore(env.DB),
    jwks: new CachedJwks(fetchImpl, now),
    github: new HttpGitHubAppClient(env.INDEX_REPOSITORY, fetchImpl, tokens),
    directory: new HttpGitHubDirectory({ fetch: withToken(fetchImpl, tokens) }),
    log: (entry) => {
      console.log(JSON.stringify(entry));
    },
  };
}
