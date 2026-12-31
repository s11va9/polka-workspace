CREATE TABLE task_milestone_reviews (
 task_id uuid NOT NULL, organization_id uuid NOT NULL, project_id uuid NOT NULL,
 version int NOT NULL CHECK (version > 0),
 decision text NOT NULL CHECK (decision IN ('pending', 'accepted', 'changes_requested')),
 criterion text NOT NULL CHECK (length(criterion) BETWEEN 1 AND 2000),
 actual text CHECK (length(actual) BETWEEN 1 AND 2000),
 evidence_url text CHECK (length(evidence_url) BETWEEN 1 AND 2000),
 author_id uuid NOT NULL, author_name text NOT NULL,
 decided_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,version),
 CHECK (decision = 'pending' OR actual IS NOT NULL),
 FOREIGN KEY(project_id,organization_id) REFERENCES projects(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id) ON DELETE CASCADE
);
