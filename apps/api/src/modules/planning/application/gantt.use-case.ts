import { transaction } from "@polka/db";
import type { Actor } from "@polka/kernel";
import { GanttPageSchema, type GanttQuery, type ScheduleOverviewQuery } from "@polka/contracts";
import { queryTasksWithin, taskScheduleLinksWithin, scheduleOverviewWithin } from "../../tasks/index.js";
import { dependencyState } from "../domain/gantt.js";
export async function ganttTasks(actor: Actor, projectId: string, input: GanttQuery) {
  return transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    const page = await queryTasksWithin(c, actor, projectId, input, input.window);
    const graph = await taskScheduleLinksWithin(
      c,
      actor,
      projectId,
      page.tasks.map((t) => t.id),
    );
    return GanttPageSchema.parse({
      ...page,
      dependenciesTruncated: graph.truncated,
      dependencies: graph.edges.map((edge) => ({ ...edge, state: dependencyState(edge) })),
    });
  });
}

export async function scheduleOverview(actor: Actor, projectId: string, input: ScheduleOverviewQuery) {
  return transaction(async (c) => {
    await c.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    return scheduleOverviewWithin(c, actor, projectId, input);
  });
}
