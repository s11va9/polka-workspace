ALTER TABLE tasks ADD COLUMN milestone boolean NOT NULL DEFAULT false;
ALTER TABLE tasks ADD CONSTRAINT tasks_milestone_date CHECK
  (NOT milestone OR (due_date IS NOT NULL AND (start_date IS NULL OR start_date=due_date)));
