import { ServiceError } from "../service-error.js";
import type { RateLimitStore } from "./store.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** [P9]: one account publishes at most this often. */
export const PUBLICATIONS_PER_HOUR = 10;
export const PUBLICATIONS_PER_DAY = 50;

/**
 * [P9]: refuses with 429 when the account has already used its hour or its day; otherwise records
 * this attempt. The count and the record are two calls, so two requests at the same instant may both pass.
 */
export async function takeRateLimit(store: RateLimitStore, accountId: number, now: Date): Promise<void> {
  const nowMs = now.getTime();
  if ((await store.countSince(accountId, nowMs - HOUR_MS)) >= PUBLICATIONS_PER_HOUR) {
    throw new ServiceError(429, "RATE_LIMITED", `at most ${PUBLICATIONS_PER_HOUR} publications per hour; try again later`, { "retry-after": "3600" });
  }
  if ((await store.countSince(accountId, nowMs - DAY_MS)) >= PUBLICATIONS_PER_DAY) {
    throw new ServiceError(429, "RATE_LIMITED", `at most ${PUBLICATIONS_PER_DAY} publications per day; try again later`, { "retry-after": "86400" });
  }
  await store.record(accountId, nowMs);
}
