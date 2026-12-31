-- F-009: the task card. A task keeps its UUID and gets a number that is unique in the organization,
-- shown as <prefix>-<number> (PLK-142); the number never changes, also when the task moves between
-- projects later. Description, type, priority, due date, assignees and followers join title and status.

-- Numbering of tasks, owned by the tasks module: one row per organization, taken under its row lock,
-- so concurrent creations get consecutive numbers and an aborted one leaves at most a gap.
CREATE TABLE task_sequences (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id),
  prefix text NOT NULL DEFAULT 'PLK' CHECK (prefix ~ '^[A-Z][A-Z0-9]{1,9}$'),
  last_number bigint NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

ALTER TABLE tasks
  ADD COLUMN number bigint,
  -- Tiptap/ProseMirror JSON of the allowed nodes (packages/contracts/src/tasks/task.schema.ts); the
  -- API validates the structure, the database keeps the shape and the size.
  ADD COLUMN description jsonb CHECK (
    description IS NULL OR (jsonb_typeof(description) = 'object' AND description->>'type' = 'doc'
      AND octet_length(description::text) <= 200000)
  ),
  ADD COLUMN type text NOT NULL DEFAULT 'task' CHECK (type IN ('task','bug','feature')),
  ADD COLUMN priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  -- A calendar day without time of day: "due on 20 October" wherever the person is.
  ADD COLUMN due_date date CHECK (due_date BETWEEN DATE '2000-01-01' AND DATE '2199-12-31'),
  -- NULL only for tasks created before F-009.
  ADD COLUMN created_by uuid REFERENCES users(id),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();

-- Existing tasks: numbers in the order they were last touched, creation time from that moment.
UPDATE tasks SET created_at = updated_at;
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY organization_id ORDER BY updated_at, id) AS n FROM tasks
)
UPDATE tasks t SET number = numbered.n FROM numbered WHERE numbered.id = t.id;
INSERT INTO task_sequences(organization_id, last_number)
  SELECT id, coalesce((SELECT max(number) FROM tasks WHERE organization_id = o.id), 0) FROM organizations o;

ALTER TABLE tasks
  ALTER COLUMN number SET NOT NULL,
  ADD CONSTRAINT tasks_number_positive CHECK (number > 0),
  ADD CONSTRAINT tasks_number_unique UNIQUE (organization_id, number);

-- Every insert gets the next number of its organization unless it brings one (imports, later).
CREATE FUNCTION tasks_assign_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.number IS NULL THEN
    INSERT INTO task_sequences AS s(organization_id, last_number) VALUES (NEW.organization_id, 1)
      ON CONFLICT (organization_id) DO UPDATE SET last_number = s.last_number + 1
      RETURNING last_number INTO NEW.number;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tasks_assign_number BEFORE INSERT ON tasks FOR EACH ROW EXECUTE FUNCTION tasks_assign_number();

-- Assignees do the work; followers are told about changes. An assignment outlives the membership
-- (the card shows a former member as inactive) until someone reassigns the task.
CREATE TABLE task_assignees (
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX task_assignees_user ON task_assignees(user_id);
CREATE TABLE task_followers (
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, user_id)
);
CREATE INDEX task_followers_user ON task_followers(user_id);
