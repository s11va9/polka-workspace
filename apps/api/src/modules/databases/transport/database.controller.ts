import { Controller, Get, Post, Body, Headers, Param, Query } from "@nestjs/common";
import {
  Id,
  DatabaseCreateSchema,
  DatabaseSourceQuerySchema,
  DatabaseCommandSchema,
  DatabaseRecordsQuerySchema,
  DatabaseRecordCreateSchema,
  DatabaseRecordCommandSchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  listDatabases,
  searchDatabaseSources,
  getDatabase,
  createDatabase,
  changeDatabase,
  listRecords,
  createRecord,
  changeRecord,
} from "../application/database.use-case.js";
@Controller("api/v1/databases")
export class DatabasesController {
  @Get() async list(@Headers("authorization") h: unknown, @Query("sourcePageId") id: unknown) {
    return listDatabases(await authenticate(bearer(h)), Id.toLowerCase().parse(id));
  }
  @Get("sources") async sources(@Headers("authorization") h: unknown, @Query() q: unknown) {
    const actor = await authenticate(bearer(h));
    const query = DatabaseSourceQuerySchema.parse(q);
    return searchDatabaseSources(actor, query.hostPageId, query.q, query.offset);
  }
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getDatabase(await authenticate(bearer(h)), Id.toLowerCase().parse(id));
  }
  @Post() async create(@Headers("authorization") h: unknown, @Body() b: unknown) {
    return createDatabase(await authenticate(bearer(h)), DatabaseCreateSchema.parse(b));
  }
  @Post(":id/commands") async change(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return changeDatabase(
      await authenticate(bearer(h)),
      Id.toLowerCase().parse(id),
      DatabaseCommandSchema.parse(b),
    );
  }
  @Get(":id/records") async records(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query() q: unknown,
  ) {
    return listRecords(
      await authenticate(bearer(h)),
      Id.toLowerCase().parse(id),
      DatabaseRecordsQuerySchema.parse(q),
    );
  }
  @Post(":id/records") async createRecord(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return createRecord(
      await authenticate(bearer(h)),
      Id.toLowerCase().parse(id),
      DatabaseRecordCreateSchema.parse(b),
    );
  }
  @Post(":id/records/:recordId/commands") async changeRecord(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("recordId") rid: unknown,
    @Body() b: unknown,
  ) {
    return changeRecord(
      await authenticate(bearer(h)),
      Id.toLowerCase().parse(id),
      Id.toLowerCase().parse(rid),
      DatabaseRecordCommandSchema.parse(b),
    );
  }
}
