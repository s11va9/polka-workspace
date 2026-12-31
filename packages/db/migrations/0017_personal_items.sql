CREATE TABLE personal_items (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 organization_id uuid NOT NULL REFERENCES organizations(id),
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('project','task','page')), target_id uuid NOT NULL,
 favorite boolean NOT NULL DEFAULT false, recent_at timestamptz, version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(user_id,kind,target_id)
);
CREATE INDEX personal_items_recent ON personal_items(user_id,recent_at DESC) WHERE recent_at IS NOT NULL;
CREATE INDEX personal_items_favorites ON personal_items(user_id,kind,target_id) WHERE favorite;
