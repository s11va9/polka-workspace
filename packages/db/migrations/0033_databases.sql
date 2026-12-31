-- Source Page is the ACL authority. Record content is an existing Page, never a second editor store.
CREATE TABLE databases (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, source_page_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200), version integer NOT NULL DEFAULT 1 CHECK(version>0),
 archived boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organization_id), FOREIGN KEY(organization_id,source_page_id) REFERENCES pages(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX databases_source ON databases(source_page_id,id);
CREATE TABLE database_properties (
 id uuid PRIMARY KEY, database_id uuid NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),
 type text NOT NULL CHECK(type IN ('text','number','date','select','multiselect','person','checkbox','url')),
 position integer NOT NULL CHECK(position>=0), archived boolean NOT NULL DEFAULT false,
 options jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options)<=100)
);
CREATE INDEX database_properties_order ON database_properties(database_id,position,id);
CREATE UNIQUE INDEX database_properties_active_name ON database_properties(database_id,lower(name)) WHERE NOT archived;
CREATE TABLE database_records (
 id uuid PRIMARY KEY, database_id uuid NOT NULL, organization_id uuid NOT NULL, page_id uuid NOT NULL UNIQUE,
 version integer NOT NULL DEFAULT 1 CHECK(version>0), values jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(values)='object' AND octet_length(values::text)<=250000),
 FOREIGN KEY(database_id,organization_id) REFERENCES databases(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,page_id) REFERENCES pages(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX database_records_page ON database_records(database_id,id);
-- Deferred to support whole-subtree scope moves. Independent Record moves are rejected even via SQL.
CREATE FUNCTION check_database_record_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM database_records r JOIN databases d ON d.id=r.database_id
   JOIN pages p ON p.id=r.page_id JOIN pages s ON s.id=d.source_page_id
   WHERE (TG_TABLE_NAME='database_records' AND r.id=NEW.id OR TG_TABLE_NAME='databases' AND d.id=NEW.id OR TG_TABLE_NAME='pages' AND (p.id=NEW.id OR s.id=NEW.id))
   AND (p.parent_id IS DISTINCT FROM s.id OR p.organization_id<>s.organization_id
     OR p.project_id IS DISTINCT FROM s.project_id OR p.owner_id IS DISTINCT FROM s.owner_id))
 THEN RAISE EXCEPTION 'Record page must retain its database source' USING ERRCODE='23514', CONSTRAINT='database_record_source'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER database_record_source AFTER INSERT OR UPDATE ON database_records DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_database_record_source();
CREATE CONSTRAINT TRIGGER database_page_source AFTER UPDATE ON pages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_database_record_source();

CREATE CONSTRAINT TRIGGER database_source_valid AFTER UPDATE ON databases DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_database_record_source();

ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check CHECK(object_type IN ('organization','user','project','task','page','upload','invitation','database','database_record'));
