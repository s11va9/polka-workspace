-- Teams are organisation-level contact groups. Membership never changes an ACL.
CREATE TABLE teams (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  owner_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (id, organization_id),
  FOREIGN KEY (owner_id, organization_id) REFERENCES users(id, organization_id)
);
CREATE UNIQUE INDEX team_owner_name ON teams(owner_id, lower(name)) WHERE archived_at IS NULL;

CREATE TABLE team_members (
  team_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (team_id, organization_id) REFERENCES teams(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, organization_id) REFERENCES users(id, organization_id)
);
CREATE INDEX teams_for_user ON team_members(user_id, team_id);

ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check CHECK(object_type IN
 ('organization','user','team','project','task','page','upload','invitation','database','database_record','timer','time_entry','estimate','export'));
