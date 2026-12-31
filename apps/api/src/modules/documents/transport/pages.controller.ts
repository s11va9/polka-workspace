import { Controller, Get, Post, Body, Headers, Param, Query } from "@nestjs/common";
import { Id, PageChildrenQuerySchema, PageCreateSchema, PageCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { getPage, pageChildren, createPage, editPage, pageLinks } from "../application/pages.use-case.js";
@Controller("api/v1/pages")
export class PagesController {
  @Get() async children(@Headers("authorization") h: unknown, @Query() q: unknown) {
    return pageChildren(await authenticate(bearer(h)), PageChildrenQuerySchema.parse(q));
  }
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getPage(await authenticate(bearer(h)), Id.parse(id));
  }
  @Get(":id/links") async links(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("includeTaskStatus") includeStatus: unknown,
  ) {
    return pageLinks(await authenticate(bearer(h)), Id.parse(id), includeStatus === "true");
  }
  @Post() async create(@Headers("authorization") h: unknown, @Body() b: unknown) {
    return createPage(await authenticate(bearer(h)), PageCreateSchema.parse(b));
  }
  @Post(":id/commands") async edit(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return editPage(await authenticate(bearer(h)), Id.parse(id), PageCommandSchema.parse(b));
  }
}
