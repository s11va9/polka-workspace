ALTER TABLE outbox_events
  ADD COLUMN dispatch_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN retry_at timestamptz,
  ADD COLUMN quarantined_at timestamptz,
  ADD COLUMN dispatch_error text;

CREATE INDEX outbox_dispatch_order ON outbox_events(created_at, id)
  WHERE dispatched_at IS NULL AND quarantined_at IS NULL;
