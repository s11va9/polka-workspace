CREATE TABLE task_estimates (
 task_id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 estimate_seconds bigint CHECK(estimate_seconds BETWEEN 0 AND 31536000),
 version int NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE
);
CREATE INDEX task_estimates_project ON task_estimates(project_id);
ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check CHECK(object_type IN ('organization','user','project','task','page','upload','invitation','database','database_record','timer','time_entry','estimate'));
