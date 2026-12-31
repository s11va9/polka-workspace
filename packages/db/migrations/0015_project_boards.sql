-- Canonical boards and columns; task identity/content survives all placement changes.
CREATE TABLE project_boards (
 id uuid PRIMARY KEY, project_id uuid NOT NULL, organization_id uuid NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80), position int NOT NULL CHECK(position>=0),
 version int NOT NULL DEFAULT 1 CHECK(version>0), archived_at timestamptz,
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 UNIQUE(project_id,id)
) ;

CREATE UNIQUE INDEX boards_project_name ON project_boards(project_id,lower(btrim(name)));
CREATE TABLE board_columns (
 id uuid PRIMARY KEY, project_id uuid NOT NULL, board_id uuid NOT NULL, name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 80),
 position int NOT NULL CHECK(position>=0), state text NOT NULL CHECK(state IN ('todo','doing','done')),
 tone text NOT NULL CHECK(tone IN ('purple','blue','orange','sage','rose','sand')), version int NOT NULL DEFAULT 1,
 archived_at timestamptz, FOREIGN KEY(project_id,board_id) REFERENCES project_boards(project_id,id) ON DELETE CASCADE,
 UNIQUE(board_id,id), UNIQUE(project_id,board_id,id), UNIQUE(board_id,name)
);
ALTER TABLE tasks ADD COLUMN board_id uuid, ADD COLUMN column_id uuid, ADD COLUMN board_rank numeric(30,12),
 ADD COLUMN cover text CHECK(cover IN ('purple','blue','orange','sage','rose','sand'));
CREATE FUNCTION initialize_project_board(p uuid,o uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE b uuid; BEGIN
 SELECT id INTO b FROM project_boards WHERE project_id=p ORDER BY position,id LIMIT 1;
 IF b IS NOT NULL THEN RETURN b; END IF;
 b:=gen_random_uuid();
 INSERT INTO project_boards(id,project_id,organization_id,name,position) VALUES(b,p,o,'Основная',0);
 INSERT INTO board_columns(id,project_id,board_id,name,position,state,tone) VALUES
 (gen_random_uuid(),p,b,'Идеи',0,'todo','purple'),(gen_random_uuid(),p,b,'В работе',1,'doing','blue'),
 (gen_random_uuid(),p,b,'На проверке',2,'doing','orange'),(gen_random_uuid(),p,b,'Готово',3,'done','sage');
 RETURN b;
END $$;
SELECT initialize_project_board(id,organization_id) FROM projects ORDER BY id;
UPDATE tasks t SET board_id=b.id,column_id=c.id FROM project_boards b,board_columns c
 WHERE b.project_id=t.project_id AND c.board_id=b.id AND c.state=t.status AND c.position=(CASE t.status WHEN 'todo' THEN 0 WHEN 'doing' THEN 1 ELSE 3 END);
WITH numbered AS (SELECT id,row_number() OVER(PARTITION BY column_id ORDER BY updated_at DESC,id)*1024 AS rank FROM tasks)
 UPDATE tasks t SET board_rank=n.rank FROM numbered n WHERE n.id=t.id;
ALTER TABLE tasks ALTER COLUMN board_id SET NOT NULL, ALTER COLUMN column_id SET NOT NULL, ALTER COLUMN board_rank SET NOT NULL,
 ADD CONSTRAINT task_board_fk FOREIGN KEY(project_id,board_id) REFERENCES project_boards(project_id,id),
 ADD CONSTRAINT task_column_fk FOREIGN KEY(project_id,board_id,column_id) REFERENCES board_columns(project_id,board_id,id);
CREATE INDEX task_board_order ON tasks(column_id,board_rank,id) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX boards_project_order ON project_boards(project_id,position,id);
CREATE INDEX columns_board_order ON board_columns(board_id,position,id);
CREATE FUNCTION project_initial_board() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM initialize_project_board(NEW.id,NEW.organization_id); RETURN NEW; END $$;
CREATE TRIGGER project_initial_board AFTER INSERT ON projects FOR EACH ROW EXECUTE FUNCTION project_initial_board();
CREATE FUNCTION assign_task_column() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c board_columns%ROWTYPE; BEGIN
 IF NEW.board_id IS NULL THEN
  SELECT id INTO NEW.board_id FROM project_boards WHERE project_id=NEW.project_id AND archived_at IS NULL ORDER BY position,id LIMIT 1;
 END IF;
 IF NEW.column_id IS NULL OR (TG_OP='UPDATE' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.column_id=OLD.column_id) THEN
  SELECT * INTO c FROM board_columns WHERE board_id=NEW.board_id AND archived_at IS NULL AND state=NEW.status ORDER BY position,id LIMIT 1;
  IF c.id IS NULL THEN RAISE EXCEPTION 'no active column for task state' USING ERRCODE='23514'; END IF;
  NEW.column_id:=c.id;
  NEW.board_rank:=NULL;
 ELSE
  SELECT * INTO c FROM board_columns WHERE id=NEW.column_id AND board_id=NEW.board_id AND project_id=NEW.project_id;
 END IF;
 IF c.id IS NULL OR c.state<>NEW.status THEN RAISE EXCEPTION 'task column/state mismatch' USING ERRCODE='23514'; END IF;
 IF (TG_OP='INSERT' OR NEW.column_id IS DISTINCT FROM OLD.column_id) AND (c.archived_at IS NOT NULL OR EXISTS(SELECT 1 FROM project_boards WHERE id=NEW.board_id AND archived_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'task destination archived' USING ERRCODE='23514';
 END IF;
 IF NEW.board_rank IS NULL THEN SELECT COALESCE(max(board_rank),0)+1024 INTO NEW.board_rank FROM tasks WHERE column_id=NEW.column_id; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_assign_column BEFORE INSERT OR UPDATE OF status,board_id,column_id,board_rank ON tasks FOR EACH ROW EXECUTE FUNCTION assign_task_column();
CREATE FUNCTION task_board_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF TG_OP='INSERT' THEN UPDATE project_boards SET version=version+1 WHERE id=NEW.board_id;
 ELSIF (NEW.board_id,NEW.column_id,NEW.board_rank,NEW.archived_at,NEW.deleted_at,NEW.version) IS DISTINCT FROM (OLD.board_id,OLD.column_id,OLD.board_rank,OLD.archived_at,OLD.deleted_at,OLD.version) THEN
 UPDATE project_boards SET version=version+1 WHERE id IN (OLD.board_id,NEW.board_id);
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER task_board_revision AFTER INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION task_board_revision();

CREATE FUNCTION column_state_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.state<>OLD.state THEN RAISE EXCEPTION 'column state is immutable' USING ERRCODE='23514'; END IF; RETURN NEW;
END $$;
CREATE TRIGGER column_state_immutable BEFORE UPDATE OF state ON board_columns FOR EACH ROW EXECUTE FUNCTION column_state_immutable();
