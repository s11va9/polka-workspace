import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from "@nestjs/common";
import { Id, LanguageSchema, TaskLifecycleCommandSchema, z } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listTaskRecovery, taskHistory, taskLifecycle } from "../application/history.use-case.js";
@Controller("api/v1")
export class TaskHistoryController {
  @Get("tasks/:id/history") async history(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("cursor") cursor: unknown,
    @Query("language") language: unknown,
  ) {
    return taskHistory(
      await authenticate(bearer(h)),
      Id.parse(id),
      Id.optional().parse(cursor),
      LanguageSchema.optional().parse(language),
    );
  }
  @Post("tasks/:id/lifecycle") @HttpCode(200) async lifecycle(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return taskLifecycle(await authenticate(bearer(h)), Id.parse(id), TaskLifecycleCommandSchema.parse(body));
  }
  @Get("projects/:id/task-recovery") async recovery(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("state") state: unknown,
    @Query("cursor") cursor: unknown,
  ) {
    return listTaskRecovery(
      await authenticate(bearer(h)),
      Id.parse(id),
      z.enum(["archived", "deleted"]).parse(state),
      Id.optional().parse(cursor),
    );
  }
}
