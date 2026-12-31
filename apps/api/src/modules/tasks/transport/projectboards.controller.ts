import { Body, Controller, Get, Headers, HttpCode, Param, Post } from "@nestjs/common";
import { Id, BoardCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listBoards, configureBoard } from "../application/projectboards.use-case.js";
@Controller("api/v1/projects/:id")
export class ProjectBoardsController {
  @Get("boards") async list(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return listBoards(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post("board-commands") @HttpCode(200) async command(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return configureBoard(await authenticate(bearer(h)), Id.parse(id), BoardCommandSchema.parse(body));
  }
}
