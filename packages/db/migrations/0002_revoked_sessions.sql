CREATE TABLE revoked_sessions (sid text PRIMARY KEY CHECK (length(sid) BETWEEN 1 AND 256), revoked_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE INDEX revoked_sessions_expires ON revoked_sessions(expires_at);
