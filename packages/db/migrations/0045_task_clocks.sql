-- Task-owned shared workflow clocks, distinct from per-author work facts (0037).
CREATE TABLE task_clocks (
 task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('stopwatch','countdown')),
 state text NOT NULL CHECK(state IN ('running','paused','disabled')),
 elapsed_ms bigint NOT NULL DEFAULT 0 CHECK(elapsed_ms BETWEEN 0 AND 315360000000),
 started_at timestamptz,
 duration_seconds int,
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 PRIMARY KEY(task_id,kind),
 CHECK((state='running')=(started_at IS NOT NULL)),
 CHECK((kind='stopwatch' AND duration_seconds IS NULL) OR
       (kind='countdown' AND duration_seconds IS NOT NULL AND duration_seconds BETWEEN 1 AND 31536000 AND elapsed_ms<=duration_seconds::bigint*1000))
);
-- Canonical status/lifecycle paths (including bulk/board placement) all stop clocks
-- in the same commit. Reopening preserves the stopped reading; resume is explicit.
CREATE FUNCTION freeze_task_clocks() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE at_time timestamptz := clock_timestamp();
BEGIN
 IF NEW.status='done' OR NEW.archived_at IS NOT NULL OR NEW.deleted_at IS NOT NULL THEN
  UPDATE task_clocks SET
   elapsed_ms=least(COALESCE(duration_seconds::bigint*1000,315360000000),
    elapsed_ms+greatest(0,floor(extract(epoch FROM at_time-started_at)*1000)::bigint)),
   state='paused',started_at=NULL,version=version+1
  WHERE task_id=NEW.id AND state='running';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_clocks_freeze AFTER UPDATE OF status,archived_at,deleted_at ON tasks
 FOR EACH ROW EXECUTE FUNCTION freeze_task_clocks();
