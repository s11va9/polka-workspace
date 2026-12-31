-- F-010: canonical hierarchy within one project, plus independent checklist items.
ALTER TABLE tasks ADD COLUMN parent_id uuid,
  ADD COLUMN completion_policy text NOT NULL DEFAULT 'block' CHECK (completion_policy IN ('block','allow_open')),
  ADD CONSTRAINT tasks_not_own_parent CHECK (parent_id IS DISTINCT FROM id),
  ADD CONSTRAINT tasks_scope_identity UNIQUE (organization_id,project_id,id),
  ADD CONSTRAINT tasks_parent_scope FOREIGN KEY (organization_id,project_id,parent_id)
    REFERENCES tasks(organization_id,project_id,id);
CREATE INDEX tasks_parent ON tasks(parent_id) WHERE parent_id IS NOT NULL;
-- Guard also rejects cycles from direct SQL. Application acquires the same project lock BEFORE
-- task rows; direct SQL may deadlock with another direct writer, in which case PostgreSQL aborts it.
CREATE FUNCTION tasks_parent_acyclic() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id THEN RETURN NEW; END IF;
  IF NEW.parent_id IS NULL THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('polka:task-tree:'||NEW.project_id::text,0));
  IF EXISTS (WITH RECURSIVE ancestors AS (
    SELECT id,parent_id FROM tasks WHERE id=NEW.parent_id
    UNION SELECT t.id,t.parent_id FROM tasks t JOIN ancestors a ON t.id=a.parent_id
  ) SELECT 1 FROM ancestors WHERE id=NEW.id) THEN
    RAISE EXCEPTION 'task hierarchy cycle' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_parent_acyclic BEFORE INSERT OR UPDATE OF parent_id ON tasks
  FOR EACH ROW EXECUTE FUNCTION tasks_parent_acyclic();
CREATE TABLE task_checklist_items (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 300),
  done boolean NOT NULL DEFAULT false,
  position integer NOT NULL CHECK (position>=0),
  assignee_id uuid REFERENCES users(id),
  due_date date CHECK (due_date BETWEEN DATE '2000-01-01' AND DATE '2199-12-31')
);
CREATE INDEX task_checklist_order ON task_checklist_items(task_id,position,id);
