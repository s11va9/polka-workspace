-- A linked view references its source, never copies Records or widens source ACL.
CREATE TABLE database_views (
 id uuid PRIMARY KEY,organization_id uuid NOT NULL,database_id uuid NOT NULL,host_page_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
 layout text NOT NULL CHECK(layout IN ('table','list','gallery')),
 query jsonb NOT NULL CHECK(jsonb_typeof(query)='object' AND octet_length(query::text)<=20000),
 version integer NOT NULL DEFAULT 1 CHECK(version>0),archived boolean NOT NULL DEFAULT false,created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(database_id,organization_id) REFERENCES databases(id,organization_id) ON DELETE CASCADE,
 FOREIGN KEY(organization_id,host_page_id) REFERENCES pages(organization_id,id) ON DELETE CASCADE
);
CREATE INDEX database_views_host ON database_views(host_page_id,created_at,id);
CREATE INDEX database_views_source ON database_views(database_id,id);
