-- Source page remains the authority for template access; revisions are immutable.
CREATE TABLE document_templates (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 page_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 schema_version text NOT NULL,
 content_seq bigint NOT NULL CHECK(content_seq >= 0),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object' AND octet_length(content::text) <= 2097152),
 created_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(page_id,organization_id) REFERENCES pages(id,organization_id)
);
CREATE INDEX document_templates_source_keyset ON document_templates(page_id,created_at DESC,id DESC);
CREATE INDEX document_templates_org_keyset ON document_templates(organization_id,created_at DESC,id DESC);
