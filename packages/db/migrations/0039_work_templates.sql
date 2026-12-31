-- F032: metadata CAS; immutable, explicitly pinned revisions. Source access is always current.
CREATE TABLE work_templates (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 source_task_id uuid, kind text NOT NULL CHECK(kind IN ('task','project')),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 version int NOT NULL DEFAULT 1 CHECK(version>0), revision_id uuid NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), archived_at timestamptz,
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,source_task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE,
 UNIQUE(organization_id,id), CHECK((kind='task')=(source_task_id IS NOT NULL))
);
CREATE TABLE work_template_revisions (
 id uuid PRIMARY KEY, template_id uuid NOT NULL, organization_id uuid NOT NULL,
 schema_version int NOT NULL CHECK(schema_version=1), snapshot jsonb NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,template_id) REFERENCES work_templates(organization_id,id) ON DELETE CASCADE,
 UNIQUE(template_id,id), CHECK(jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=2200000)
);
ALTER TABLE work_templates ADD CONSTRAINT work_template_current_revision FOREIGN KEY(id,revision_id) REFERENCES work_template_revisions(template_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX work_templates_scope ON work_templates(project_id,created_at DESC,id DESC);
CREATE FUNCTION immutable_work_template_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'work template revisions are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER immutable_work_template_revision BEFORE UPDATE ON work_template_revisions FOR EACH ROW EXECUTE FUNCTION immutable_work_template_revision();
