import { githubHeaders } from "../../github/index.js";

const API = "https://api.github.com";
const EXCERPT_LENGTH = 300;

export interface ApiAnswer {
  readonly status: number;
  readonly text: string;
}

/** Calls of the GitHub API as the App: every request carries the installation token. */
export class GitHubApi {
  constructor(
    private readonly fetchImpl: typeof fetch,
    private readonly token: () => Promise<string>,
  ) {}

  async call(method: string, path: string, body?: unknown, accept?: string): Promise<ApiAnswer> {
    const headers = githubHeaders(await this.token());
    if (accept !== undefined) headers["Accept"] = accept;
    const init: RequestInit = { method, headers, redirect: "follow" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    const response = await this.fetchImpl(`${API}${path}`, init);
    return { status: response.status, text: await response.text() };
  }

  /** The parsed JSON of a successful call; `undefined` for 404; an error for any other status. */
  async json(method: string, path: string, body?: unknown): Promise<Record<string, unknown> | undefined> {
    const answer = await this.call(method, path, body);
    if (answer.status === 404) return undefined;
    return asObject(parseAnswer(method, path, answer));
  }
}

/** Throws unless the status is 2xx. */
export function assertOk(method: string, path: string, answer: ApiAnswer): void {
  if (answer.status < 200 || answer.status > 299) {
    throw new Error(`GitHub ${method} ${path}: status ${answer.status}: ${answer.text.slice(0, EXCERPT_LENGTH)}`);
  }
}

export function parseAnswer(method: string, path: string, answer: ApiAnswer): unknown {
  assertOk(method, path, answer);
  return JSON.parse(answer.text);
}

export function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function textField(fields: Record<string, unknown>, key: string): string {
  const value = fields[key];
  if (typeof value !== "string") throw new Error(`GitHub answer has no text field "${key}"`);
  return value;
}
