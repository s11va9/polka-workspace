import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from "@nestjs/common";
import { Id, LinkCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { getTaskLinks, editTaskLinks } from "../application/links.use-case.js";
@Controller("api/v1/tasks")
export class LinksController {
  // Older clients validate a strict target shape. Return its status only when requested.
  @Get(":id/links") async list(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("includeStatus") includeStatus: unknown,
  ) {
    return getTaskLinks(await authenticate(bearer(h)), Id.parse(id), includeStatus === "true");
  }
  @Post(":id/links") @HttpCode(200) async edit(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return editTaskLinks(await authenticate(bearer(h)), Id.parse(id), LinkCommandSchema.parse(body));
  }
}
