import type { SessionRecord, SessionStore } from "./store.js";

/** An in-memory `SessionStore` for tests. */
export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, SessionRecord>();

  put(tokenHash: string, record: SessionRecord): Promise<void> {
    this.sessions.set(tokenHash, record);
    return Promise.resolve();
  }

  find(tokenHash: string): Promise<SessionRecord | undefined> {
    return Promise.resolve(this.sessions.get(tokenHash));
  }

  delete(tokenHash: string): Promise<boolean> {
    return Promise.resolve(this.sessions.delete(tokenHash));
  }

  /** The stored hashes, so a test can check that no token is kept. */
  hashes(): string[] {
    return [...this.sessions.keys()];
  }
}
