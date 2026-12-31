-- Private work manifests exist before S3 I/O. No page/upload is published until verified.
ALTER TABLE document_templates ADD COLUMN assets jsonb NOT NULL DEFAULT '[]'::jsonb
 CHECK(jsonb_typeof(assets)='array' AND jsonb_array_length(assets)<=100);
CREATE TABLE file_clone_batches (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 actor_id uuid NOT NULL REFERENCES users(id),
 session_id text CHECK(session_id IS NULL OR length(session_id)<=256),
 auth_expires_at timestamptz NOT NULL,
 source_page_id uuid NOT NULL,
 destination_project_id uuid,
 destination_parent_id uuid,
 page_id uuid NOT NULL UNIQUE,
 state text NOT NULL DEFAULT 'copying' CHECK(state IN ('copying','paused','ready','published','failed','cancelled')),
 error_code text CHECK(error_code IN ('access','source_changed','malware','checksum','content_type','size','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(source_page_id,organization_id) REFERENCES pages(id,organization_id),
 FOREIGN KEY(destination_project_id,organization_id) REFERENCES projects(id,organization_id),
 FOREIGN KEY(destination_parent_id,organization_id) REFERENCES pages(id,organization_id)
);
CREATE TABLE file_clone_items (
 id uuid PRIMARY KEY,
 batch_id uuid NOT NULL REFERENCES file_clone_batches(id),
 source_id uuid NOT NULL,
 source_key text NOT NULL,
 filename text NOT NULL,
 content_type text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('image','file')),
 size bigint NOT NULL CHECK(size>0 AND size<=20971520),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','copying','ready')),
 object_key text UNIQUE,
 scanner_engine text CHECK(scanner_engine IS NULL OR length(scanner_engine) BETWEEN 3 AND 120),
 lease_token uuid,
 lease_until timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 retry_at timestamptz,
 UNIQUE(batch_id,source_id),
 CHECK((lease_token IS NULL)=(lease_until IS NULL)),
 CHECK(state <> 'ready' OR (object_key IS NOT NULL AND scanner_engine IS NOT NULL))
);
CREATE TABLE file_clone_attempts (
 token uuid PRIMARY KEY,
 item_id uuid NOT NULL REFERENCES file_clone_items(id),
 object_key text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 cleanup_after timestamptz NOT NULL DEFAULT now()+interval '5 minutes'
);
CREATE INDEX file_clone_due ON file_clone_items(retry_at,lease_until) WHERE state<>'ready';
CREATE INDEX file_clone_cleanup ON file_clone_attempts(cleanup_after);
-- Document module owns the frozen creation intent; worker never imports its private repository.
CREATE TABLE document_template_clone_intents (
 id uuid PRIMARY KEY REFERENCES file_clone_batches(id),
 actor_id uuid NOT NULL REFERENCES users(id),
 command_id uuid NOT NULL,
 template_id uuid NOT NULL REFERENCES document_templates(id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),
 input jsonb NOT NULL CHECK(jsonb_typeof(input)='object'),
 UNIQUE(actor_id,command_id)
);
