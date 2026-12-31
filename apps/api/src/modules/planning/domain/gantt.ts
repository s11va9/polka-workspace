import type { ScheduleEdge, GanttDependency } from "@polka/contracts";
// Inclusive all-day finish: FS permits a successor only on a later calendar day.
export function dependencyState(edge: ScheduleEdge): GanttDependency["state"] {
  if (!edge.from || !edge.to) return "restricted";
  const finish = edge.from.dueDate,
    start = edge.to.startDate ?? edge.to.dueDate;
  if (!finish || !start) return "undated";
  return start > finish ? "satisfied" : "violated";
}
