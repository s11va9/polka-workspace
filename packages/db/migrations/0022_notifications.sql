-- F021 metadata only: titles/snippets are resolved through current source ACL when reading.
CREATE TABLE notifications (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id),
 project_id uuid NOT NULL REFERENCES projects(id),
 task_id uuid NOT NULL,
 message_id uuid,
 kind text NOT NULL CHECK(kind IN ('mention','task_change','reminder')),
 effect_key text NOT NULL CHECK(length(effect_key) BETWEEN 1 AND 240),
 read_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id),
 UNIQUE(user_id,effect_key),
 CHECK((kind='mention')=(message_id IS NOT NULL))
);
CREATE INDEX notifications_user_created ON notifications(user_id,created_at DESC,id DESC);
CREATE INDEX notifications_user_unread ON notifications(user_id,project_id,created_at DESC,id DESC) WHERE read_at IS NULL;
CREATE TABLE notification_preferences (
 user_id uuid PRIMARY KEY REFERENCES users(id),
 timezone text NOT NULL DEFAULT 'UTC' CHECK(length(timezone) BETWEEN 1 AND 64),
 channels jsonb NOT NULL CHECK(jsonb_typeof(channels)='object'),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_mutes (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id),
 project_id uuid NOT NULL REFERENCES projects(id),
 task_id uuid,
 muted boolean NOT NULL,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id),
 UNIQUE NULLS NOT DISTINCT(user_id,project_id,task_id)
);
CREATE TABLE notification_deliveries (
 id uuid PRIMARY KEY,
 notification_id uuid NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
 channel text NOT NULL CHECK(channel IN ('in_app','email')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','sending','sent','cancelled','failed','uncertain')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token uuid,
 lease_until timestamptz,
 retry_at timestamptz,
 sent_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(notification_id,channel),
 CHECK((lease_token IS NULL)=(lease_until IS NULL)),
 CHECK((state='sending')=(lease_token IS NOT NULL)),
 CHECK((state='sent')=(sent_at IS NOT NULL))
);
CREATE INDEX notification_deliveries_due ON notification_deliveries(state,retry_at,lease_until) WHERE state IN ('pending','sending');
