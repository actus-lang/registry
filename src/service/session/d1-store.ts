import type { D1Database } from "../env.js";
import type { SessionRecord, SessionStore } from "./store.js";

interface SessionRow {
  readonly account_id: number;
  readonly created_at: number;
  readonly expires_at: number;
}

/** A `SessionStore` over the `sessions` table of `schema.sql`. */
export class D1SessionStore implements SessionStore {
  constructor(private readonly database: D1Database) {}

  async put(tokenHash: string, record: SessionRecord): Promise<void> {
    await this.database
      .prepare("INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .bind(tokenHash, record.accountId, record.createdAt, record.expiresAt)
      .run();
  }

  async find(tokenHash: string): Promise<SessionRecord | undefined> {
    const row = await this.database
      .prepare("SELECT account_id, created_at, expires_at FROM sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .first<SessionRow>();
    if (row === null) return undefined;
    return { accountId: row.account_id, createdAt: row.created_at, expiresAt: row.expires_at };
  }

  async delete(tokenHash: string): Promise<boolean> {
    const existing = await this.find(tokenHash);
    if (existing === undefined) return false;
    await this.database.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return true;
  }
}
