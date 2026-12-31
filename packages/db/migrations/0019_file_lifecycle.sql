-- F020 lifecycle. Old rows stay private; legacy files without SHA256 are never automatically clean.
ALTER TABLE uploads DROP CONSTRAINT uploads_state_check;
ALTER TABLE uploads ALTER COLUMN upload_id DROP NOT NULL;
ALTER TABLE uploads ADD COLUMN task_id uuid;
ALTER TABLE uploads ADD CONSTRAINT uploads_task_source FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id);
ALTER TABLE uploads ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE uploads ADD COLUMN expected_sha256 text CHECK(expected_sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE uploads ADD COLUMN actual_sha256 text CHECK(actual_sha256 ~ '^[0-9a-f]{64}$');
ALTER TABLE uploads ADD COLUMN lease_token uuid;
ALTER TABLE uploads ADD COLUMN lease_until timestamptz;
ALTER TABLE uploads ADD COLUMN retry_at timestamptz;
ALTER TABLE uploads ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0);
ALTER TABLE uploads ADD COLUMN rejection text CHECK(rejection IN ('size','checksum','content_type','malware','legacy_unverifiable'));
ALTER TABLE uploads ADD COLUMN scanner_engine text CHECK(scanner_engine IS NULL OR length(scanner_engine) BETWEEN 3 AND 120);
ALTER TABLE uploads ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE uploads ADD CONSTRAINT uploads_lease_pair CHECK((lease_token IS NULL)=(lease_until IS NULL));
ALTER TABLE uploads ADD CONSTRAINT uploads_state_check CHECK(state IN ('preparing','pending','completing','pending_scan','scanning','available','quarantined','aborting','aborted','deleting','deleted'));
ALTER TABLE uploads ADD CONSTRAINT uploads_available_check CHECK(state <> 'available' OR (expected_sha256 IS NOT NULL AND actual_sha256 IS NOT NULL AND actual_sha256=expected_sha256 AND scanner_engine IS NOT NULL AND rejection IS NULL));
ALTER TABLE uploads ADD CONSTRAINT uploads_quarantine_reason CHECK(state <> 'quarantined' OR rejection IS NOT NULL);
CREATE INDEX uploads_task_created ON uploads(project_id,task_id,created_at DESC,id) WHERE state NOT IN ('aborted','deleted');
CREATE INDEX uploads_work_due ON uploads(state,retry_at,lease_until,updated_at) WHERE state IN ('preparing','pending','completing','pending_scan','scanning','aborting','deleting');
-- A durable command intent exists before network I/O. Results/failures are frozen after commit.
CREATE TABLE upload_operations (
 actor_id uuid NOT NULL REFERENCES users(id),
 command_type text NOT NULL CHECK(command_type IN ('start','complete','abort','delete')),
 command_id uuid NOT NULL,
 upload_id uuid NOT NULL REFERENCES uploads(id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 result jsonb,
 error_code text CHECK(error_code IN ('validation_error','forbidden','not_found','conflict')),
 error_status integer CHECK(error_status IN (400,403,404,409)),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_id,command_type,command_id),
 CHECK((error_code IS NULL)=(error_status IS NULL)),
 CHECK(result IS NULL OR error_code IS NULL)
);
CREATE INDEX upload_operations_upload ON upload_operations(upload_id);
