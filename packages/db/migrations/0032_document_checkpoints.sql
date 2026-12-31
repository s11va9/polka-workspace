-- Physical CRDT checkpoints are separate from immutable user-visible versions.
-- Readers must deploy checkpoint awareness together BEFORE enabling pruning.
CREATE TABLE document_checkpoints (
 page_id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 seq bigint NOT NULL CHECK(seq > 0),
 data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 2097152),
 checksum text NOT NULL CHECK(checksum ~ '^[0-9a-f]{64}$'),
 schema_version text NOT NULL CHECK(schema_version IN ('1','2')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(page_id,organization_id) REFERENCES pages(id,organization_id)
);
