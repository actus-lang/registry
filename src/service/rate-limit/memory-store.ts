import type { RateLimitStore } from "./store.js";

/** An in-memory `RateLimitStore` for tests. */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly attempts: { accountId: number; atMs: number }[] = [];

  countSince(accountId: number, sinceMs: number): Promise<number> {
    return Promise.resolve(this.attempts.filter((attempt) => attempt.accountId === accountId && attempt.atMs >= sinceMs).length);
  }

  record(accountId: number, atMs: number): Promise<void> {
    this.attempts.push({ accountId, atMs });
    return Promise.resolve();
  }
}
