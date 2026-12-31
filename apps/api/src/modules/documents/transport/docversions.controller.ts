import { Controller, Get, Post, Body, Headers, Param, Query } from "@nestjs/common";
import { Id, DocumentVersionCommandSchema, DocumentVersionQuerySchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listVersions, readVersion, versionCommand } from "../application/docversions.use-case.js";
@Controller("api/v1/pages/:pageId/versions")
export class DocumentVersionsController {
  @Get() async list(@Headers("authorization") h: unknown, @Param("pageId") id: unknown, @Query() q: unknown) {
    return listVersions(await authenticate(bearer(h)), Id.parse(id), DocumentVersionQuerySchema.parse(q));
  }
  @Get(":id") async read(
    @Headers("authorization") h: unknown,
    @Param("pageId") page: unknown,
    @Param("id") id: unknown,
  ) {
    return readVersion(await authenticate(bearer(h)), Id.parse(page), Id.parse(id));
  }
  @Post("commands") async command(
    @Headers("authorization") h: unknown,
    @Param("pageId") id: unknown,
    @Body() b: unknown,
  ) {
    return versionCommand(await authenticate(bearer(h)), Id.parse(id), DocumentVersionCommandSchema.parse(b));
  }
}
