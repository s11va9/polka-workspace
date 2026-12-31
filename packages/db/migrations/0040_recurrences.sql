-- Automation owns schedules and occurrence leases. Pinned intent is never supplied by the worker.
CREATE TABLE recurrence_schedules (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 project_id uuid NOT NULL,
 owner_id uuid NOT NULL REFERENCES users(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 template_id uuid NOT NULL REFERENCES work_templates(id) ON DELETE CASCADE,
 revision_id uuid NOT NULL,
 intent jsonb NOT NULL,
 pattern jsonb NOT NULL,
 state text NOT NULL DEFAULT 'active' CHECK(state IN ('active','paused','suspended','completed','archived')),
 next_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 reason text CHECK(reason IN ('access_changed','invalid_intent','worker_failed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(template_id,revision_id) REFERENCES work_template_revisions(template_id,id),
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE
);
CREATE INDEX recurrence_due ON recurrence_schedules(next_at,id) WHERE state='active';
CREATE INDEX recurrence_owner ON recurrence_schedules(owner_id) WHERE state<>'archived';
CREATE INDEX recurrence_project ON recurrence_schedules(project_id,created_at DESC,id DESC);
CREATE TABLE recurrence_occurrences (
 id uuid PRIMARY KEY,
 schedule_id uuid NOT NULL REFERENCES recurrence_schedules(id) ON DELETE CASCADE,
 instant timestamptz NOT NULL,
 local_date date NOT NULL,
 schedule_version integer NOT NULL,
 template_id uuid NOT NULL,
 revision_id uuid NOT NULL,
 intent jsonb NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','completed','cancelled')),
 capability_hash text,
 lease_until timestamptz,
 generation integer NOT NULL DEFAULT 0,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts >= 0),
 retry_at timestamptz NOT NULL DEFAULT now(),
 result jsonb,
 completed_at timestamptz,
 UNIQUE(schedule_id,instant),
 CHECK((state='completed') = (result IS NOT NULL)),
 FOREIGN KEY(template_id,revision_id) REFERENCES work_template_revisions(template_id,id)
);
CREATE INDEX recurrence_retry ON recurrence_occurrences(schedule_id,retry_at) WHERE state='pending';
