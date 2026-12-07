/** What the service keeps of a registry token (ADR-0143 [P6]). */
export interface SessionRecord {
  readonly accountId: number;
  /** Milliseconds since the epoch. */
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** Sessions by the SHA-256 of their token, as 64 lower case hex digits. The token itself is never stored. */
export interface SessionStore {
  put(tokenHash: string, record: SessionRecord): Promise<void>;
  find(tokenHash: string): Promise<SessionRecord | undefined>;
  /** Removes the session; true when there was one. */
  delete(tokenHash: string): Promise<boolean>;
}
