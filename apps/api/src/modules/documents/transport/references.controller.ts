import { Controller, Get, Headers, Param, Query } from "@nestjs/common";
import { Id, z } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listPageReferences } from "../application/references.use-case.js";
@Controller("api/v1/projects")
export class PageReferencesController {
  @Get(":id/pages") async list(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("cursor") cursor: unknown,
    @Query("q") q: unknown,
  ) {
    return listPageReferences(
      await authenticate(bearer(h)),
      Id.parse(id),
      Id.optional().parse(cursor),
      z.string().trim().min(1).max(160).optional().parse(q),
    );
  }
}
