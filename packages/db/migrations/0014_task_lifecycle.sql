-- Archive and reversible deletion are separate operations; descendants share an operation UUID.
ALTER TABLE tasks ADD COLUMN archived_at timestamptz, ADD COLUMN archive_group uuid,
 ADD COLUMN deleted_at timestamptz, ADD COLUMN delete_group uuid;
ALTER TABLE tasks ADD CONSTRAINT tasks_archive_group CHECK ((archived_at IS NULL) = (archive_group IS NULL));
ALTER TABLE tasks ADD CONSTRAINT tasks_delete_group CHECK ((deleted_at IS NULL) = (delete_group IS NULL));
CREATE INDEX tasks_active_project ON tasks(project_id,updated_at DESC,id) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX tasks_recovery_project ON tasks(project_id,updated_at DESC,id) WHERE archived_at IS NOT NULL OR deleted_at IS NOT NULL;
CREATE INDEX audit_task_cursor ON audit_events(organization_id,aggregate_id,created_at DESC,id DESC);
