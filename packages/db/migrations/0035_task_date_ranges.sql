-- F028 calendar-only dates. A due date is an inclusive end, never a UTC instant.
ALTER TABLE tasks ADD COLUMN start_date date;
ALTER TABLE tasks ADD CONSTRAINT task_date_range CHECK (
 start_date IS NULL OR (due_date IS NOT NULL AND start_date<=due_date AND start_date BETWEEN DATE '2000-01-01' AND DATE '2199-12-31')
);
CREATE INDEX tasks_calendar_ranges ON tasks(project_id,due_date,start_date,id) WHERE archived_at IS NULL AND deleted_at IS NULL;
