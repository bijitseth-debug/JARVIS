
-- JARVIS authentication rate limiting.
-- Stores hashed identifiers, not raw IP addresses.

CREATE TABLE auth_rate_limits (
  identifier_hash TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0
    CHECK (attempts >= 0),
  window_started_at INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_auth_rate_limits_updated
  ON auth_rate_limits(updated_at);
