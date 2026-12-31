export { TaskClocksController } from "./transport/systemstickers.controller.js";
import type { PoolClient } from "@polka/db";
export { TaskHistoryController } from "./transport/history.controller.js";
export { TasksController } from "./transport/tasks.controller.js";
export { LinksController } from "./transport/links.controller.js";
export { FieldsController } from "./transport/fields.controller.js";
export { initializeProjectDefaults } from "./application/default-stickers.use-case.js";
export { countTasks, projectTaskSummaries } from "./application/tasks.use-case.js";

export { ProjectBoardsController } from "./transport/projectboards.controller.js";
export { readBoard, readColumn, movePlacement } from "./application/board.use-case.js";
export { listBoardColumns } from "./application/projectboards.use-case.js";

export { queryTasks, queryTasksWithin, queryMyTasks, bulkTasks } from "./application/query.use-case.js";

export { taskReference, taskPageBacklinks } from "./application/links.use-case.js";

export { taskAccess, readableTaskSources } from "./application/access.use-case.js";

export { notificationSourcesSQL, notificationSource, notificationMessagesSQL } from "@polka/task-source";

export { taskScheduleLinksWithin, scheduleOverviewWithin } from "./application/schedule.use-case.js";

export { createTaskWithin } from "./application/tasks.use-case.js";

export {
  guardWorkTemplateSource,
  guardTemplateBoard,
  captureWorkSnapshot,
  initializeTemplateProject,
  applyWorkSnapshot,
  lockTemplateProject,
} from "./application/templates.use-case.js";

// Source-owned live search projection; consumers supply current readable project scopes.
export const taskSearchSourceSQL = `SELECT 'task'::text AS kind,t.id,t.organization_id,t.project_id,
 NULL::uuid AS owner_id,t.title,t.search_body AS body,s.prefix||'-'||t.number AS key,
 p.name AS project_name,t.search_vector AS vector,''::tsvector AS body_vector FROM tasks t
 JOIN projects p ON p.id=t.project_id JOIN project_boards b ON b.id=t.board_id
 JOIN task_sequences s ON s.organization_id=t.organization_id
 WHERE t.archived_at IS NULL AND t.deleted_at IS NULL AND p.archived_at IS NULL AND b.archived_at IS NULL`;

export { normalizeTaskKey } from "./domain/query.js";
export async function taskSearchKeyPrefix(c: PoolClient, organizationId: string) {
  return (
    await c.query<{ prefix: string }>("SELECT prefix FROM task_sequences WHERE organization_id=$1", [
      organizationId,
    ])
  ).rows[0]?.prefix;
}
