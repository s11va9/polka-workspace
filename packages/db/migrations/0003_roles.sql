-- F-005/F-006/F-007 (docs/evidence/S01/roles-decision.md, approved by the owner 2026-10-08).

-- People: global role and account type are checked on every request; position is a free-text label.
ALTER TABLE users
  ADD COLUMN global_role text NOT NULL DEFAULT 'user' CHECK (global_role IN ('superuser','admin','user')),
  ADD COLUMN account_type text NOT NULL DEFAULT 'internal' CHECK (account_type IN ('internal','external')),
  ADD COLUMN email text CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN position text CHECK (length(position) BETWEEN 1 AND 120),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);
CREATE UNIQUE INDEX users_email ON users(organization_id, email) WHERE email IS NOT NULL;
CREATE INDEX users_superusers ON users(organization_id) WHERE global_role = 'superuser';

-- Projects: reversible archive, creator, optimistic version.
ALTER TABLE projects
  ADD COLUMN archived_at timestamptz,
  ADD COLUMN created_by uuid REFERENCES users(id),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD CONSTRAINT projects_name_check CHECK (length(trim(name)) BETWEEN 1 AND 120);

-- Memberships: manager / member / guest; a member's extra grants and explicit denials; project position.
-- S00 "viewer" saw the whole project, so it becomes a member without write capabilities, not a guest.
ALTER TABLE project_members
  ADD COLUMN granted text[] NOT NULL DEFAULT '{}',
  ADD COLUMN denied text[] NOT NULL DEFAULT '{}',
  ADD COLUMN position text CHECK (length(position) BETWEEN 1 AND 120),
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  DROP CONSTRAINT project_members_role_check;
UPDATE project_members SET role = 'member', denied = '{create,edit_fields,change_status,manage_structure}'
  WHERE role = 'viewer';
ALTER TABLE project_members
  ADD CONSTRAINT project_members_role_check CHECK (role IN ('manager','member','guest')),
  ADD CONSTRAINT project_members_granted_check
    CHECK (granted <@ ARRAY['invite','share','export']::text[] AND (role = 'member' OR granted = '{}')),
  ADD CONSTRAINT project_members_denied_check
    CHECK (denied <@ ARRAY['create','edit_fields','change_status','manage_structure','comment','attach']::text[]
           AND (role = 'member' OR denied = '{}'));
CREATE INDEX project_members_user ON project_members(user_id);

-- One-time install command: the first superuser is granted to a verified email at first sign-in.
CREATE TABLE bootstrap_grants (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  global_role text NOT NULL CHECK (global_role = 'superuser'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, email)
);

-- Journal for administrators: who did what to which object, when. No names, text or content;
-- kept three calendar months. Product history of tasks stays in audit_events.
CREATE TABLE audit_log (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor_type text NOT NULL CHECK (actor_type IN ('user','system')),
  actor_id uuid REFERENCES users(id),
  action text NOT NULL CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  object_type text NOT NULL CHECK (object_type IN ('organization','user','project','task','page','upload')),
  object_id uuid NOT NULL,
  target_user_id uuid REFERENCES users(id),
  correlation_id uuid,
  reason text CHECK (length(reason) BETWEEN 1 AND 500),
  CHECK ((actor_type = 'user') = (actor_id IS NOT NULL))
);
CREATE INDEX audit_log_page ON audit_log(organization_id, occurred_at DESC, id DESC);
CREATE INDEX audit_log_retention ON audit_log(occurred_at);

-- Last outcome of periodic jobs (journal retention): a failing job is visible, not silent.
CREATE TABLE job_runs (
  job text PRIMARY KEY,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0,
  last_result jsonb
);
