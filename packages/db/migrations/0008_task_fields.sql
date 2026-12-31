-- F-011: custom fields of a project (shown on board cards they are the "stickers") and their values
-- on tasks. A field keeps its ID and type for life; options of select fields keep their IDs inside the
-- definition. Renaming, hiding, reordering or archiving a field or an option never deletes a value.
CREATE TABLE task_field_definitions (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  type text NOT NULL
    CHECK (type IN ('text','number','date','select','multiselect','person','checkbox','url')),
  options jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(options)='array' AND jsonb_array_length(options)<=100
      AND (jsonb_array_length(options)=0 OR type IN ('select','multiselect'))),
  show_on_card boolean NOT NULL DEFAULT false,
  position integer NOT NULL CHECK (position>=0),
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id,organization_id) REFERENCES projects(id,organization_id),
  CONSTRAINT task_field_definitions_scope UNIQUE (project_id,id)
);
-- Two active fields of a project never share a name; an archived one may be renamed back later.
CREATE UNIQUE INDEX task_field_definitions_name ON task_field_definitions(project_id,lower(name))
  WHERE archived_at IS NULL;
CREATE INDEX task_field_definitions_order ON task_field_definitions(project_id,position,id);
-- The type and the project of a field never change: a value is always read with the type it was
-- written with.
CREATE FUNCTION task_field_identity_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.type IS DISTINCT FROM OLD.type OR NEW.project_id IS DISTINCT FROM OLD.project_id
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'task field type and project are fixed' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER task_field_identity_fixed BEFORE UPDATE ON task_field_definitions
  FOR EACH ROW EXECUTE FUNCTION task_field_identity_fixed();
-- The version of a project's field schema: every schema change raises it once, and the
-- project.fields_changed event carries it.
CREATE TABLE task_field_schemas (
  project_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  version integer NOT NULL CHECK (version>0),
  FOREIGN KEY (project_id,organization_id) REFERENCES projects(id,organization_id)
);
-- A value belongs to a task and a field of the same project.
ALTER TABLE tasks ADD CONSTRAINT tasks_project_identity UNIQUE (project_id,id);
CREATE TABLE task_field_values (
  project_id uuid NOT NULL,
  task_id uuid NOT NULL,
  field_id uuid NOT NULL,
  value jsonb NOT NULL CHECK (jsonb_typeof(value) IN ('string','number','boolean','array')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id,field_id),
  FOREIGN KEY (project_id,task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY (project_id,field_id) REFERENCES task_field_definitions(project_id,id)
);
CREATE INDEX task_field_values_field ON task_field_values(field_id);
