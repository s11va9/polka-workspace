-- 0042 remains reserved for the owner-deferred F033 draft; never reuse it.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE FUNCTION polka_rich_plaintext(node jsonb) RETURNS text LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE result text := ''; child jsonb;
BEGIN
 IF jsonb_typeof(node) <> 'object' THEN RETURN ''; END IF;
 IF node->>'type' = 'text' THEN RETURN coalesce(node->>'text',''); END IF;
 IF jsonb_typeof(node->'content') = 'array' THEN
  FOR child IN SELECT value FROM jsonb_array_elements(node->'content') LOOP
   result := result || polka_rich_plaintext(child);
   IF child->>'type' <> 'text' THEN result := result || E'\n'; END IF;
  END LOOP;
 END IF;
 RETURN result;
END $$;
CREATE FUNCTION polka_search_vector(title text, body text) RETURNS tsvector LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT setweight(to_tsvector('russian'::regconfig,title) || to_tsvector('simple'::regconfig,title),'A')
     || setweight(to_tsvector('russian'::regconfig,body) || to_tsvector('simple'::regconfig,body),'B')
$$;
ALTER TABLE tasks ADD COLUMN search_body text GENERATED ALWAYS AS (polka_rich_plaintext(coalesce(description,'{}'::jsonb))) STORED;
ALTER TABLE tasks ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (polka_search_vector(title,polka_rich_plaintext(coalesce(description,'{}'::jsonb)))) STORED;
CREATE INDEX tasks_search_fts ON tasks USING gin(search_vector) WHERE archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX tasks_search_title ON tasks USING gin(title gin_trgm_ops) WHERE archived_at IS NULL AND deleted_at IS NULL;
ALTER TABLE pages ADD COLUMN search_body text NOT NULL DEFAULT '';
-- NULL means existing durable content still needs the bounded backfill.
ALTER TABLE pages ADD COLUMN search_content_seq bigint;
ALTER TABLE pages ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (polka_search_vector(title,'')) STORED;
CREATE INDEX pages_search_fts ON pages USING gin(search_vector) WHERE archived_at IS NULL;
CREATE INDEX pages_search_title ON pages USING gin(title gin_trgm_ops) WHERE archived_at IS NULL;
ALTER TABLE projects ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (polka_search_vector(name,'')) STORED;
CREATE INDEX projects_search_fts ON projects USING gin(search_vector) WHERE archived_at IS NULL;
CREATE INDEX projects_search_title ON projects USING gin(name gin_trgm_ops) WHERE archived_at IS NULL;

-- Search-only derived updates do not change the page tree. Avoid taking its global lock
-- after collab has already locked the document/source row (opposite metadata lock order).
CREATE OR REPLACE FUNCTION serialize_page_tree() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND
  (to_jsonb(NEW)-ARRAY['search_body','search_content_seq','search_vector']) =
  (to_jsonb(OLD)-ARRAY['search_body','search_content_seq','search_vector']) THEN RETURN NEW; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('polka:page-tree:'||NEW.organization_id::text,0));
 RETURN NEW;
END $$;

-- A valid document can contain 1M characters, exceeding a single tsvector's 1MB limit.
-- Bounded overlapping parts preserve full-text coverage without changing durable content.
CREATE TABLE page_search_chunks (
 page_id uuid NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
 ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 128),
 body text NOT NULL CHECK(length(body)<=8704),
 vector tsvector GENERATED ALWAYS AS (polka_search_vector('',body)) STORED,
 PRIMARY KEY(page_id,ordinal)
);
CREATE INDEX page_search_chunks_fts ON page_search_chunks USING gin(vector);
CREATE INDEX page_search_chunks_text ON page_search_chunks USING gin(body gin_trgm_ops);
