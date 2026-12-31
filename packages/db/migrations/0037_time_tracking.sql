-- User/organization identity is already constrained by migration0024.
CREATE TABLE time_timers (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, task_id uuid NOT NULL,
 author_id uuid NOT NULL, started_at timestamptz NOT NULL, stopped_at timestamptz, cancelled_at timestamptz,
 version int NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE,
 FOREIGN KEY(author_id,organization_id) REFERENCES users(id,organization_id),
 UNIQUE(id,project_id,task_id,author_id),
 CHECK(started_at=date_trunc('second',started_at)),
 CHECK(stopped_at IS NULL OR (stopped_at>=started_at AND stopped_at=date_trunc('second',stopped_at))),
 CHECK(cancelled_at IS NULL OR cancelled_at=date_trunc('second',cancelled_at)),
 CHECK(stopped_at IS NULL OR cancelled_at IS NULL)
);
CREATE UNIQUE INDEX time_one_active_timer ON time_timers(author_id) WHERE stopped_at IS NULL AND cancelled_at IS NULL;
CREATE TABLE time_entries (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL, project_id uuid NOT NULL, task_id uuid NOT NULL,
 author_id uuid NOT NULL, timer_id uuid UNIQUE, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 duration_seconds bigint NOT NULL CHECK(duration_seconds BETWEEN 0 AND 315360000),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=1000), voided boolean NOT NULL DEFAULT false,
 version int NOT NULL DEFAULT 1 CHECK(version>0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE,
 FOREIGN KEY(author_id,organization_id) REFERENCES users(id,organization_id),
 FOREIGN KEY(timer_id,project_id,task_id,author_id) REFERENCES time_timers(id,project_id,task_id,author_id),
 CHECK(started_at=date_trunc('second',started_at) AND ended_at=date_trunc('second',ended_at)),
 CHECK(ended_at>=started_at AND duration_seconds=extract(epoch FROM ended_at-started_at)::bigint)
);
CREATE INDEX time_task_page ON time_entries(task_id,created_at DESC,id DESC);
CREATE INDEX time_project_period ON time_entries(project_id,started_at) WHERE NOT voided;
CREATE INDEX time_author_period ON time_entries(author_id,started_at) WHERE NOT voided;
ALTER TABLE audit_log DROP CONSTRAINT audit_log_object_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_object_type_check CHECK(object_type IN ('organization','user','project','task','page','upload','invitation','database','database_record','timer','time_entry'));
