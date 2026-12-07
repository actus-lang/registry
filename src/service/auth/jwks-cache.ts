import { type JSONWebKeySet } from "jose";

/** The signing keys of GitHub Actions. `refresh` asks for a fresh copy, for a key that was not in the cached one. */
export interface JwksSource {
  get(refresh: boolean): Promise<JSONWebKeySet>;
}

export const GITHUB_ACTIONS_JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";

const CACHE_LIFETIME_MS = 60 * 60 * 1000;
const MIN_REFRESH_INTERVAL_MS = 60 * 1000;

/** Fetches a JWKS and keeps it for an hour; a forced refresh is allowed at most once a minute. */
export class CachedJwks implements JwksSource {
  private keys: JSONWebKeySet | undefined;
  private fetchedAt = 0;

  constructor(
    private readonly fetchImpl: typeof fetch,
    private readonly now: () => Date,
    private readonly url: string = GITHUB_ACTIONS_JWKS_URL,
  ) {}

  async get(refresh: boolean): Promise<JSONWebKeySet> {
    const age = this.now().getTime() - this.fetchedAt;
    const usable = this.keys !== undefined && age < (refresh ? MIN_REFRESH_INTERVAL_MS : CACHE_LIFETIME_MS);
    if (this.keys !== undefined && usable) return this.keys;
    const response = await this.fetchImpl(this.url, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`the GitHub Actions key set answered ${response.status}`);
    this.keys = (await response.json()) as JSONWebKeySet;
    this.fetchedAt = this.now().getTime();
    return this.keys;
  }
}
