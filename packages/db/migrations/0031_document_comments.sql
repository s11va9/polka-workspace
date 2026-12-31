-- Comments belong to the current page source; anchors advance atomically with durable content.
CREATE TABLE document_comment_threads (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 page_id uuid NOT NULL,
 created_by uuid NOT NULL REFERENCES users(id),
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 resolved_at timestamptz,
 resolved_by uuid REFERENCES users(id),
 deleted_at timestamptz,
 anchor_state text NOT NULL CHECK(anchor_state IN ('anchored','orphaned')),
 anchor_start bytea,
 anchor_end bytea,
 block_id uuid,
 from_offset integer,
 to_offset integer,
 anchor_seq bigint NOT NULL CHECK(anchor_seq >= 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organization_id),
 FOREIGN KEY(page_id,organization_id) REFERENCES pages(id,organization_id),
 CHECK((resolved_at IS NULL) = (resolved_by IS NULL)),
 CHECK((anchor_state='anchored' AND anchor_start IS NOT NULL AND anchor_end IS NOT NULL AND block_id IS NOT NULL AND from_offset IS NOT NULL AND to_offset IS NOT NULL AND from_offset >= 0 AND to_offset > from_offset AND to_offset-from_offset <= 5000 AND octet_length(anchor_start) BETWEEN 1 AND 256 AND octet_length(anchor_end) BETWEEN 1 AND 256)
    OR (anchor_state='orphaned' AND anchor_start IS NULL AND anchor_end IS NULL AND block_id IS NULL AND from_offset IS NULL AND to_offset IS NULL))
);
CREATE INDEX document_comment_threads_page_keyset ON document_comment_threads(page_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
CREATE INDEX document_comment_threads_anchor ON document_comment_threads(page_id) WHERE anchor_state='anchored' AND deleted_at IS NULL;
CREATE TABLE document_comment_messages (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 thread_id uuid NOT NULL,
 author_id uuid NOT NULL REFERENCES users(id),
 body text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz,
 FOREIGN KEY(thread_id,organization_id) REFERENCES document_comment_threads(id,organization_id),
 CHECK((deleted_at IS NULL AND body IS NOT NULL AND length(body) BETWEEN 1 AND 10000) OR (deleted_at IS NOT NULL AND body IS NULL))
);
CREATE INDEX document_comment_messages_thread_keyset ON document_comment_messages(thread_id,created_at,id);
