import { Controller, Post, HttpCode, Headers, Param, Body } from "@nestjs/common";
import { Id, GanttQuerySchema, ScheduleOverviewQuerySchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { ganttTasks, scheduleOverview } from "../application/gantt.use-case.js";
@Controller("api/v1/projects")
export class GanttController {
  @Post(":id/schedule-overview")
  @HttpCode(200)
  async overview(
    @Headers("authorization") header: unknown,
    @Param("id") id: unknown,
    @Body() input: unknown,
  ) {
    return scheduleOverview(
      await authenticate(bearer(header)),
      Id.parse(id),
      ScheduleOverviewQuerySchema.parse(input),
    );
  }
  @Post(":id/gantt")
  @HttpCode(200)
  async query(
    @Headers("authorization") header: string | undefined,
    @Param("id") id: string,
    @Body() input: unknown,
  ) {
    return ganttTasks(await authenticate(bearer(header)), Id.parse(id), GanttQuerySchema.parse(input));
  }
}
