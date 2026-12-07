/** Accepted publication attempts per account, for the limit of [P9]. */
export interface RateLimitStore {
  /** The attempts of the account at or after `sinceMs` (milliseconds since the epoch). */
  countSince(accountId: number, sinceMs: number): Promise<number>;
  record(accountId: number, atMs: number): Promise<void>;
}
