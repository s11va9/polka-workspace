-- Immutable snapshots retain content/history; restore appends a new CRDT update.
CREATE TABLE document_snapshots (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 page_id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 content_seq bigint NOT NULL CHECK(content_seq >= 0),
 schema_version text NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(reason IN ('manual','before_restore','restored')),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
 data bytea NOT NULL CHECK(octet_length(data) <= 2097152),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(page_id,organization_id) REFERENCES pages(id,organization_id)
);
CREATE INDEX document_snapshots_page_keyset ON document_snapshots(page_id,created_at DESC,id DESC);
