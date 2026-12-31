-- MinIO lists MPU only for an exact object key. Every application key has a manifest before S3 init.
ALTER TABLE uploads ADD COLUMN multipart_checked_at timestamptz;
CREATE INDEX uploads_multipart_sweep ON uploads(updated_at,id) WHERE multipart_checked_at IS NULL AND state IN ('available','quarantined','aborted','deleted');
