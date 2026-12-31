-- F-006: each person's own order of projects on their shelf. A personal preference only: it grants
-- nothing, and an entry disappears with the project or the person.
CREATE TABLE shelf_entries (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sort_key integer NOT NULL CHECK (sort_key >= 0),
  PRIMARY KEY (user_id, project_id)
);
