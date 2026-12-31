import { Controller, Get, Post, Patch, Headers, Param, Query, Body, HttpCode } from "@nestjs/common";
import {
  Id,
  RecurrenceCreateSchema,
  RecurrenceCommandSchema,
  RecurrencePreviewSchema,
  RecurrenceDatesSchema,
} from "@polka/contracts";
import { previewRecurrence } from "@polka/automation-runtime";
import { authenticate, bearer } from "../../identity/index.js";
import {
  createRecurrence,
  listRecurrences,
  commandRecurrence,
  recurrenceHistory,
  readRecurrence,
  executeRecurrence,
} from "../application/recurrences.use-case.js";
@Controller("api/v1")
export class RecurrencesController {
  @Get("projects/:id/recurrences") list(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Query("cursor") cursor?: string,
  ) {
    return authenticate(bearer(h)).then((a) =>
      listRecurrences(a, Id.parse(id), cursor ? Id.parse(cursor) : undefined),
    );
  }
  @Post("projects/:id/recurrences") @HttpCode(200) create(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then((a) =>
      createRecurrence(a, Id.parse(id), RecurrenceCreateSchema.parse(v)),
    );
  }
  @Get("recurrences/:id") read(@Headers("authorization") h: string | undefined, @Param("id") id: string) {
    return authenticate(bearer(h)).then((a) => readRecurrence(a, Id.parse(id)));
  }
  @Patch("recurrences/:id") command(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then((a) =>
      commandRecurrence(a, Id.parse(id), RecurrenceCommandSchema.parse(v)),
    );
  }
  @Get("recurrences/:id/history") history(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
  ) {
    return authenticate(bearer(h)).then((a) => recurrenceHistory(a, Id.parse(id)));
  }
  @Post("recurrences/preview") @HttpCode(200) preview(
    @Headers("authorization") h: string | undefined,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then(() => {
      const x = RecurrencePreviewSchema.parse(v);
      return RecurrenceDatesSchema.parse({ dates: previewRecurrence(x.pattern, x.from) });
    });
  }
}
@Controller("internal/automation/occurrences")
export class RecurrenceExecutionController {
  @Post(":id/execute") @HttpCode(200) execute(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
  ) {
    return executeRecurrence(Id.parse(id), bearer(h));
  }
}
