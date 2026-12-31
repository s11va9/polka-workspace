import { Controller, Post, HttpCode, Headers, Param, Body } from "@nestjs/common";
import { Id, CalendarQuerySchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { calendarTasks } from "../application/dates.use-case.js";
@Controller("api/v1/projects")
export class CalendarController {
  @Post(":id/calendar") @HttpCode(200) async query(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return calendarTasks(await authenticate(bearer(h)), Id.parse(id), CalendarQuerySchema.parse(body));
  }
}
