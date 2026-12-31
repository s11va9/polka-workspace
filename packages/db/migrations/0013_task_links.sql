-- F-012: typed relations. Tombstones survive a deleted target without exposing its metadata.
ALTER TABLE pages ADD COLUMN archived_at timestamptz;
ALTER TABLE pages ADD CONSTRAINT pages_org_identity UNIQUE (organization_id,id);
ALTER TABLE tasks ADD CONSTRAINT tasks_org_identity UNIQUE (organization_id,id);
CREATE TABLE task_links (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, source_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('related','blocks','page')),
 target_task_id uuid, target_page_id uuid,
 created_by uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,source_id) REFERENCES tasks(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,target_task_id) REFERENCES tasks(organization_id,id) ON DELETE SET NULL (target_task_id),
 FOREIGN KEY(organization_id,target_page_id) REFERENCES pages(organization_id,id) ON DELETE SET NULL (target_page_id),
 CHECK (source_id IS DISTINCT FROM target_task_id),
 CHECK ((kind='page' AND target_task_id IS NULL) OR (kind<>'page' AND target_page_id IS NULL))
);
CREATE UNIQUE INDEX task_links_related_unique ON task_links(organization_id,least(source_id,target_task_id),greatest(source_id,target_task_id)) WHERE kind='related' AND target_task_id IS NOT NULL;
CREATE UNIQUE INDEX task_links_direct_unique ON task_links(source_id,kind,target_task_id) WHERE target_task_id IS NOT NULL AND kind='blocks';
CREATE UNIQUE INDEX task_links_page_unique ON task_links(source_id,target_page_id) WHERE kind='page' AND target_page_id IS NOT NULL;
CREATE INDEX task_links_source ON task_links(source_id,created_at,id);
CREATE INDEX task_links_target ON task_links(target_task_id,created_at,id);
CREATE FUNCTION check_task_link_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind<>'blocks' OR NEW.target_task_id IS NULL THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('polka:task-links:'||NEW.organization_id::text,0));
 IF EXISTS (
  WITH RECURSIVE reached(id) AS (
   SELECT NEW.target_task_id
   UNION SELECT l.target_task_id FROM task_links l JOIN reached r ON l.source_id=r.id
   WHERE l.organization_id=NEW.organization_id AND l.kind='blocks' AND l.target_task_id IS NOT NULL AND l.id<>NEW.id
  ) SELECT 1 FROM reached WHERE id=NEW.source_id
 ) THEN RAISE EXCEPTION 'task dependency cycle' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_link_dag BEFORE INSERT OR UPDATE OF source_id,target_task_id,kind ON task_links FOR EACH ROW EXECUTE FUNCTION check_task_link_cycle();
