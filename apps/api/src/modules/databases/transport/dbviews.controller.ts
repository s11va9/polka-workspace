import { Controller, Get, Post, HttpCode, Param, Query, Headers, Body } from "@nestjs/common";
import {
  Id,
  DatabaseViewCreateSchema,
  DatabaseViewCommandSchema,
  DatabaseViewQuerySchema,
  DatabaseRecordCreateSchema,
  DatabaseRecordCommandSchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  listDatabaseViews,
  getDatabaseView,
  createDatabaseView,
  changeDatabaseView,
  queryDatabaseView,
  createViewRecord,
  changeViewRecord,
} from "../application/dbviews.use-case.js";
const Key = Id.toLowerCase();
@Controller("api/v1/database-views")
export class DatabaseViewsController {
  @Get() async list(@Headers("authorization") h: unknown, @Query("hostPageId") id: unknown) {
    return listDatabaseViews(await authenticate(bearer(h)), Key.parse(id));
  }
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getDatabaseView(await authenticate(bearer(h)), Key.parse(id));
  }
  @Post() async create(@Headers("authorization") h: unknown, @Body() b: unknown) {
    return createDatabaseView(await authenticate(bearer(h)), DatabaseViewCreateSchema.parse(b));
  }
  @Post(":id/commands") async edit(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return changeDatabaseView(
      await authenticate(bearer(h)),
      Key.parse(id),
      DatabaseViewCommandSchema.parse(b),
    );
  }
  @Post(":id/query") @HttpCode(200) async query(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return queryDatabaseView(await authenticate(bearer(h)), Key.parse(id), DatabaseViewQuerySchema.parse(b));
  }
  @Post(":id/records") async record(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return createViewRecord(
      await authenticate(bearer(h)),
      Key.parse(id),
      DatabaseRecordCreateSchema.parse(b),
    );
  }
  @Post(":id/records/:recordId/commands") async changeRecord(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("recordId") rid: unknown,
    @Body() b: unknown,
  ) {
    return changeViewRecord(
      await authenticate(bearer(h)),
      Key.parse(id),
      Key.parse(rid),
      DatabaseRecordCommandSchema.parse(b),
    );
  }
}
