import { Controller, Get, Post, Headers, Param, Query, Body } from "@nestjs/common";
import { Id, DocumentCommentQuerySchema, DocumentCommentCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listComments, readComment, commentCommand } from "../application/comments.use-case.js";
@Controller("api/v1/pages/:pageId/comments")
export class DocumentCommentsController {
  @Get() async list(@Headers("authorization") h: unknown, @Param("pageId") id: unknown, @Query() q: unknown) {
    return listComments(await authenticate(bearer(h)), Id.parse(id), DocumentCommentQuerySchema.parse(q));
  }
  @Get(":id") async read(
    @Headers("authorization") h: unknown,
    @Param("pageId") page: unknown,
    @Param("id") id: unknown,
    @Query() q: unknown,
  ) {
    return readComment(
      await authenticate(bearer(h)),
      Id.parse(page),
      Id.parse(id),
      DocumentCommentQuerySchema.parse(q),
    );
  }
  @Post("commands") async command(
    @Headers("authorization") h: unknown,
    @Param("pageId") id: unknown,
    @Body() b: unknown,
  ) {
    return commentCommand(await authenticate(bearer(h)), Id.parse(id), DocumentCommentCommandSchema.parse(b));
  }
}
