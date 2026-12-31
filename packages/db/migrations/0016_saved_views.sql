CREATE TABLE saved_views (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 owner_id uuid NOT NULL REFERENCES users(id), name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80),
 visibility text NOT NULL CHECK(visibility IN ('personal','shared')), board_id uuid,
 spec jsonb NOT NULL CHECK(jsonb_typeof(spec)='object'), layout jsonb NOT NULL CHECK(jsonb_typeof(layout)='object'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,board_id) REFERENCES project_boards(project_id,id) ON DELETE CASCADE
);
CREATE INDEX saved_views_scope ON saved_views(project_id,owner_id,visibility) WHERE deleted_at IS NULL;
CREATE INDEX tasks_query_due ON tasks(project_id,due_date,id) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX tasks_query_updated ON tasks(project_id,updated_at DESC,id) WHERE archived_at IS NULL AND deleted_at IS NULL;
