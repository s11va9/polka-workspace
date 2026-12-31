-- Existing page IDs and Yjs updates stay intact. Personal scope is explicit, never a fake project.
ALTER TABLE users ADD CONSTRAINT users_org_identity UNIQUE(id,organization_id);
ALTER TABLE pages ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE pages ADD COLUMN owner_id uuid;
ALTER TABLE pages ADD COLUMN parent_id uuid;
ALTER TABLE pages ADD COLUMN archive_group uuid;
ALTER TABLE pages ADD COLUMN position bigint NOT NULL DEFAULT 1024;
ALTER TABLE pages ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);
ALTER TABLE pages ADD COLUMN icon text NOT NULL DEFAULT 'page' CHECK(icon IN ('page','book','idea','briefcase','code','note'));
ALTER TABLE pages ADD COLUMN cover text NOT NULL DEFAULT 'none' CHECK(cover IN ('none','sand','forest','ocean','lavender'));
ALTER TABLE pages ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE pages ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE pages ADD CONSTRAINT pages_scope CHECK((project_id IS NULL)<>(owner_id IS NULL));
ALTER TABLE pages ADD CONSTRAINT pages_owner FOREIGN KEY(owner_id,organization_id) REFERENCES users(id,organization_id);
ALTER TABLE pages ADD CONSTRAINT pages_parent FOREIGN KEY(organization_id,parent_id) REFERENCES pages(organization_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pages ADD CONSTRAINT pages_title CHECK(length(trim(title)) BETWEEN 1 AND 200);
CREATE INDEX pages_children ON pages(organization_id,coalesce(project_id,owner_id),parent_id,position,id) WHERE archived_at IS NULL;
ALTER TABLE personal_items ALTER COLUMN project_id DROP NOT NULL;
ALTER TABLE personal_items ADD CONSTRAINT personal_items_personal_page CHECK(project_id IS NOT NULL OR kind='page');
CREATE TABLE page_links(
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,source_id uuid NOT NULL,target_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),created_by uuid NOT NULL REFERENCES users(id),
 FOREIGN KEY(organization_id,source_id) REFERENCES pages(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,target_id) REFERENCES pages(organization_id,id) ON DELETE CASCADE,
 CHECK(source_id<>target_id), UNIQUE(source_id,target_id)
);
CREATE INDEX page_links_backlinks ON page_links(target_id,source_id);
-- A common lock serializes metadata structure, including direct SQL; scope changes validate at commit.
CREATE FUNCTION serialize_page_tree() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('polka:page-tree:'||NEW.organization_id::text,0));
 RETURN NEW;
END $$;
CREATE TRIGGER page_tree_serial BEFORE INSERT OR UPDATE ON pages FOR EACH ROW EXECUTE FUNCTION serialize_page_tree();
CREATE FUNCTION check_page_tree() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_page pages; parent_page pages; invalid boolean;
BEGIN
 SELECT * INTO current_page FROM pages WHERE id=NEW.id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF current_page.parent_id IS NOT NULL THEN
  SELECT * INTO parent_page FROM pages WHERE id=current_page.parent_id;
  IF NOT FOUND OR parent_page.organization_id<>current_page.organization_id
    OR parent_page.project_id IS DISTINCT FROM current_page.project_id
    OR parent_page.owner_id IS DISTINCT FROM current_page.owner_id
    OR (current_page.archived_at IS NULL AND parent_page.archived_at IS NOT NULL)
  THEN RAISE EXCEPTION 'page parent scope/archive mismatch' USING ERRCODE='23514'; END IF;
 END IF;
 WITH RECURSIVE ancestors(id,parent_id,path,cycle) AS (
  SELECT id,parent_id,ARRAY[id],false FROM pages WHERE id=current_page.id
  UNION ALL SELECT p.id,p.parent_id,a.path||p.id,p.id=ANY(a.path)
  FROM ancestors a JOIN pages p ON p.id=a.parent_id WHERE NOT a.cycle AND cardinality(a.path)<=16
 ) SELECT coalesce(bool_or(cycle OR cardinality(path)>16),false) INTO invalid FROM ancestors;
 IF invalid THEN RAISE EXCEPTION 'page tree cycle/depth' USING ERRCODE='23514'; END IF;
 -- A parent changed alone cannot leave existing children in another scope.
 IF EXISTS(SELECT 1 FROM pages c WHERE c.parent_id=current_page.id AND
  (c.project_id IS DISTINCT FROM current_page.project_id OR c.owner_id IS DISTINCT FROM current_page.owner_id
   OR (c.archived_at IS NULL AND current_page.archived_at IS NOT NULL)))
 THEN RAISE EXCEPTION 'page child scope/archive mismatch' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER page_tree_valid AFTER INSERT OR UPDATE ON pages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_page_tree();
