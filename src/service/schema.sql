-- The D1 schema of the publishing service (ADR-0143 [P6], [P9]). Times are milliseconds since the epoch.

-- A registry token is never stored; only its SHA-256, as 64 lower case hex digits.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  account_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- One row per accepted publication attempt of an account, for the rate limit.
CREATE TABLE IF NOT EXISTS publish_attempts (
  account_id INTEGER NOT NULL,
  attempted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS publish_attempts_by_account ON publish_attempts (account_id, attempted_at);
