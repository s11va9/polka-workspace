import { Controller, Get, Post, Patch, Headers, Body, Param, Query, HttpCode } from "@nestjs/common";
import {
  Id,
  StartTimerSchema,
  TimerCommandSchema,
  CreateTimeEntrySchema,
  CorrectTimeEntrySchema,
  TimeEntriesQuerySchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  activeTimer,
  startTimer,
  commandTimer,
  taskTime,
  createEntry,
  correctEntry,
  readEntry,
} from "../application/timetrack.use-case.js";
const actor = (h: string | undefined) => authenticate(bearer(h));
@Controller("api/v1")
export class TimeController {
  @Get("time/active") active(@Headers("authorization") h: string | undefined) {
    return actor(h).then((a) => activeTimer(a));
  }
  @Get("tasks/:id/time") async entries(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Query() q: unknown,
  ) {
    return taskTime(await actor(h), Id.parse(id), TimeEntriesQuerySchema.parse(q).cursor);
  }
  @Post("tasks/:id/time/start") @HttpCode(200) async start(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return startTimer(await actor(h), Id.parse(id), StartTimerSchema.parse(v));
  }
  @Post("time/timers/:id/commands") @HttpCode(200) async timer(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return commandTimer(await actor(h), Id.parse(id), TimerCommandSchema.parse(v));
  }
  @Post("tasks/:id/time/entries") async create(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return createEntry(await actor(h), Id.parse(id), CreateTimeEntrySchema.parse(v));
  }
  @Get("time/entries/:id") async read(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
  ) {
    return readEntry(await actor(h), Id.parse(id));
  }
  @Patch("time/entries/:id") async correct(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return correctEntry(await actor(h), Id.parse(id), CorrectTimeEntrySchema.parse(v));
  }
}
