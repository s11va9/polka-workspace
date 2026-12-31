-- Owner 2026-10-12: a task may have no priority. New tasks start without one. The former silent default
-- "medium" was never shown on the board, so existing "medium" values become "none" (owner's choice);
-- earlier explicit choices stay visible in the task history.
ALTER TABLE tasks DROP CONSTRAINT tasks_priority_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_priority_check CHECK (priority IN ('none','low','medium','high'));
ALTER TABLE tasks ALTER COLUMN priority SET DEFAULT 'none';
UPDATE tasks SET priority = 'none' WHERE priority = 'medium';
