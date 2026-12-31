-- assign_task_column() appends after the last rank, including archived
-- and deleted rows. The partial board display index excludes both.
CREATE INDEX task_append_rank ON tasks (column_id, board_rank);
