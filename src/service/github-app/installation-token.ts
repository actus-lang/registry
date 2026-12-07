import { SignJWT, importPKCS8 } from "jose";
import { githubHeaders } from "../../github/index.js";

const API = "https://api.github.com";
const APP_JWT_LIFETIME_SECONDS = 9 * 60;
const CLOCK_SKEW_SECONDS = 60;
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export interface InstallationTokenOptions {
  readonly appId: string;
  /** The private key of the App as PKCS#8 PEM. */
  readonly privateKeyPem: string;
  readonly installationId: string;
  readonly fetch: typeof fetch;
  readonly now: () => Date;
}

/** [P10]: the installation token of the registry App, made from an App JWT (RS256) and kept until shortly before it expires. */
export class InstallationTokenProvider {
  private cached: { readonly token: string; readonly expiresAtMs: number } | undefined;

  constructor(private readonly options: InstallationTokenOptions) {}

  async token(): Promise<string> {
    const nowMs = this.options.now().getTime();
    if (this.cached !== undefined && this.cached.expiresAtMs - REFRESH_MARGIN_MS > nowMs) return this.cached.token;
    this.cached = await this.requestToken(nowMs);
    return this.cached.token;
  }

  private async appJwt(nowMs: number): Promise<string> {
    const key = await importPKCS8(this.options.privateKeyPem, "RS256");
    const issuedAt = Math.floor(nowMs / 1000) - CLOCK_SKEW_SECONDS;
    return new SignJWT({})
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(this.options.appId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + APP_JWT_LIFETIME_SECONDS + CLOCK_SKEW_SECONDS)
      .sign(key);
  }

  private async requestToken(nowMs: number): Promise<{ token: string; expiresAtMs: number }> {
    const jwt = await this.appJwt(nowMs);
    const url = `${API}/app/installations/${this.options.installationId}/access_tokens`;
    const response = await this.options.fetch(url, { method: "POST", headers: githubHeaders(jwt) });
    if (!response.ok) throw new Error(`GitHub installation token: status ${response.status}`);
    const body = (await response.json()) as Record<string, unknown>;
    const { token, expires_at: expiresAt } = body;
    if (typeof token !== "string" || typeof expiresAt !== "string") throw new Error("GitHub installation token: unexpected answer");
    return { token, expiresAtMs: Date.parse(expiresAt) };
  }
}
