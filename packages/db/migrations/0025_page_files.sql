-- Page-bound files follow current page ACL after a tree move; object keys remain immutable.
ALTER TABLE uploads ADD COLUMN organization_id uuid;
UPDATE uploads u SET organization_id=p.organization_id FROM projects p WHERE p.id=u.project_id;
ALTER TABLE uploads ADD COLUMN page_id uuid;
ALTER TABLE uploads ALTER COLUMN project_id DROP NOT NULL;
CREATE FUNCTION polka_upload_organization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.organization_id IS NULL THEN
    IF NEW.page_id IS NOT NULL THEN SELECT organization_id INTO NEW.organization_id FROM pages WHERE id=NEW.page_id;
    ELSE SELECT organization_id INTO NEW.organization_id FROM projects WHERE id=NEW.project_id; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER upload_organization BEFORE INSERT ON uploads FOR EACH ROW EXECUTE FUNCTION polka_upload_organization();
ALTER TABLE uploads ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE uploads ADD CONSTRAINT uploads_source CHECK
 ((page_id IS NOT NULL AND project_id IS NULL AND task_id IS NULL) OR (page_id IS NULL AND project_id IS NOT NULL));
ALTER TABLE uploads ADD CONSTRAINT uploads_page_org_fk FOREIGN KEY(page_id,organization_id) REFERENCES pages(id,organization_id);
ALTER TABLE uploads ADD CONSTRAINT uploads_project_org_fk FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id);
CREATE INDEX uploads_page_created ON uploads(page_id,created_at DESC,id DESC) WHERE page_id IS NOT NULL;
