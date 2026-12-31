export { pageReference } from "./application/references.use-case.js";
export { PageReferencesController } from "./transport/references.controller.js";

export { PagesController } from "./transport/pages.controller.js";

export { DocumentVersionsController } from "./transport/docversions.controller.js";

export { TemplatesController } from "./transport/templates.controller.js";

export { DocumentCommentsController } from "./transport/comments.controller.js";

export {
  treeLock as lockPageTreeWithin,
  createPageWithin,
  editPageWithin,
  pageContextWithin,
} from "./application/pages.use-case.js";

export const pageSearchSourceSQL = `SELECT 'page'::text AS kind,d.id,d.organization_id,d.project_id,
 d.owner_id,d.title,coalesce(ch.body,'') AS body,NULL::text AS key,p.name AS project_name,d.search_vector AS vector,coalesce(ch.vector,''::tsvector) AS body_vector
 FROM pages d LEFT JOIN projects p ON p.id=d.project_id LEFT JOIN page_search_chunks ch ON ch.page_id=d.id
 WHERE d.archived_at IS NULL AND (d.project_id IS NULL OR p.archived_at IS NULL)`;
