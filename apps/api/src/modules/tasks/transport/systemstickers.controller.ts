import { Controller, Get, Post, Headers, Param, Body, HttpCode } from "@nestjs/common";
import { Id, TaskClockCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { readTaskClocks, commandTaskClock } from "../application/systemstickers.use-case.js";
@Controller("api/v1/tasks")
export class TaskClocksController {
  @Get(":id/clocks") async read(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return readTaskClocks(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post(":id/clocks/commands") @HttpCode(200) async command(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return commandTaskClock(await authenticate(bearer(h)), Id.parse(id), TaskClockCommandSchema.parse(body));
  }
}
