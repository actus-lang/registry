import type { D1Database } from "../env.js";
import type { RateLimitStore } from "./store.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A `RateLimitStore` over the `publish_attempts` table of `schema.sql`. Rows older than a day are removed on write. */
export class D1RateLimitStore implements RateLimitStore {
  constructor(private readonly database: D1Database) {}

  async countSince(accountId: number, sinceMs: number): Promise<number> {
    const row = await this.database
      .prepare("SELECT COUNT(*) AS attempts FROM publish_attempts WHERE account_id = ? AND attempted_at >= ?")
      .bind(accountId, sinceMs)
      .first<{ attempts: number }>();
    return row?.attempts ?? 0;
  }

  async record(accountId: number, atMs: number): Promise<void> {
    await this.database.prepare("DELETE FROM publish_attempts WHERE attempted_at < ?").bind(atMs - DAY_MS).run();
    await this.database.prepare("INSERT INTO publish_attempts (account_id, attempted_at) VALUES (?, ?)").bind(accountId, atMs).run();
  }
}
