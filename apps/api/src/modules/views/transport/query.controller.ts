import { Body, Controller, Get, Headers, HttpCode, Param, Post } from "@nestjs/common";
import { Id, QueryRequestSchema, SaveViewSchema, BulkTasksSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { queryTasks, bulkTasks, listViews, saveView } from "../application/query.use-case.js";
@Controller("api/v1/projects/:id")
export class QueryController {
  @Post("task-query") @HttpCode(200) async query(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return queryTasks(await authenticate(bearer(h)), Id.parse(id), QueryRequestSchema.parse(body));
  }
  @Post("task-bulk") @HttpCode(200) async bulk(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return bulkTasks(await authenticate(bearer(h)), Id.parse(id), BulkTasksSchema.parse(body));
  }
  @Get("views") async views(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return listViews(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post("view-commands") @HttpCode(200) async save(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return saveView(await authenticate(bearer(h)), Id.parse(id), SaveViewSchema.parse(body));
  }
}
