export { ShelvesController, ShelfOrderController } from "./transport/shelves.controller.js";

export { projectReference } from "./application/reference.use-case.js";

export { createProjectWithin } from "./application/shelves.use-case.js";

export const projectSearchSourceSQL = `SELECT 'project'::text AS kind,p.id,p.organization_id,p.id AS project_id,
 NULL::uuid AS owner_id,p.name AS title,''::text AS body,NULL::text AS key,p.name AS project_name,p.search_vector AS vector,''::tsvector AS body_vector
 FROM projects p WHERE p.archived_at IS NULL`;
