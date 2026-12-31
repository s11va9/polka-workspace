import type { Actor } from "@polka/kernel";
import type { CalendarQuery } from "@polka/contracts";
import { queryTasks } from "../../tasks/index.js";
import { calendarTaskQuery } from "../domain/dates.js";
export function calendarTasks(actor: Actor, projectId: string, input: CalendarQuery) {
  const { request, window } = calendarTaskQuery(input);
  return queryTasks(actor, projectId, request, window);
}
