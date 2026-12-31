-- File object cleanup is idempotent and outside SQL transactions.
ALTER TABLE uploads ADD COLUMN purged_at timestamptz;
CREATE INDEX uploads_quarantine_cleanup ON uploads(updated_at,id) WHERE state='quarantined' AND purged_at IS NULL;
