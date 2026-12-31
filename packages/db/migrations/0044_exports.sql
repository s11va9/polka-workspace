-- F035: private, finite export delegations. No access tokens or source content in this ledger.
CREATE TABLE export_runs (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id),
 actor_id uuid NOT NULL REFERENCES users(id),
 target jsonb NOT NULL CHECK(jsonb_typeof(target)='object'),
 scope_project_id uuid, scope_owner_id uuid, source_page_id uuid,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','running','ready','failed','cancelled','expired')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 processed integer NOT NULL DEFAULT 0 CHECK(processed BETWEEN 0 AND 100000),
 bytes bigint NOT NULL DEFAULT 0 CHECK(bytes BETWEEN 0 AND 268435456),
 lease_token uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 artifact_key text, error text CHECK(error IN ('access_changed','limit_exceeded','processing_failed')),
 warnings jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(warnings)='array'),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 CHECK((scope_project_id IS NOT NULL)<>(scope_owner_id IS NOT NULL))
);
CREATE INDEX export_runs_expiry ON export_runs(expires_at,id) WHERE state<>'expired';
CREATE INDEX export_runs_active_lease ON export_runs(lease_token) WHERE state='running';
CREATE INDEX export_runs_owner ON export_runs(organization_id,actor_id,created_at DESC,id DESC);
CREATE INDEX export_runs_pending ON export_runs(state,lease_until,created_at) WHERE state IN ('queued','running');
CREATE TABLE export_artifacts (
 key text PRIMARY KEY CHECK(key ~ '^exports/[0-9a-f-]+/[0-9a-f-]+$'),
 run_id uuid NOT NULL REFERENCES export_runs(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), last_removed_at timestamptz
);
ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check CHECK(object_type IN
 ('organization','user','project','task','page','upload','invitation','database','database_record','timer','time_entry','estimate','export'));
