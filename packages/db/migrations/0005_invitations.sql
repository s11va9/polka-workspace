-- F-093 (docs/evidence/S01/invitations-decision.md, approved by the owner 2026-10-08): invitations to a
-- project by verified email, without tokens. A live invitation is pending (the address already has an
-- account, 72 hours) or pending_account (an administrator has to create the account, 7 days);
-- accepted, declined, revoked and expired are terminal.
CREATE TABLE invitations (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  inviter_id uuid NOT NULL REFERENCES users(id),
  email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
  role text NOT NULL CHECK (role IN ('member','guest')),
  state text NOT NULL CHECK (state IN ('pending_account','pending','accepted','declined','revoked','expired')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((state IN ('pending_account','pending')) = (decided_at IS NULL)),
  CHECK (expires_at > created_at)
);
-- One live invitation per project and address: a resend revokes the previous one first.
CREATE UNIQUE INDEX invitations_live ON invitations(project_id, email) WHERE state IN ('pending_account','pending');
CREATE INDEX invitations_recipient ON invitations(organization_id, email) WHERE state IN ('pending_account','pending');
CREATE INDEX invitations_expiry ON invitations(expires_at) WHERE state IN ('pending_account','pending');
CREATE INDEX invitations_project ON invitations(project_id, created_at DESC);

-- Mail delivery of an invitation, owned by the worker: one row per invitation, retried with backoff.
CREATE TABLE invitation_deliveries (
  invitation_id uuid PRIMARY KEY REFERENCES invitations(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sent','failed','skipped')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz,
  sent_at timestamptz
);

-- The journal also records invitations and mail delivery failures.
ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check
  CHECK (object_type IN ('organization','user','project','task','page','upload','invitation'));
