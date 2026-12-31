import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query } from "@nestjs/common";
import { Id, z, MovePlacementSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { readBoard, readColumn, listBoardColumns, movePlacement } from "../application/board.use-case.js";
@Controller("api/v1")
export class BoardController {
  @Get("boards/:id/columns") async columns(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return listBoardColumns(await authenticate(bearer(h)), Id.parse(id));
  }
  @Get("boards/:id") async board(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("focus") focus: unknown,
  ) {
    return readBoard(await authenticate(bearer(h)), Id.parse(id), Id.optional().parse(focus));
  }
  @Get("boards/:id/columns/:column/tasks") async column(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("column") column: unknown,
    @Query("cursor") cursor: unknown,
    @Query("before") before: unknown,
    @Query("version") version: unknown,
  ) {
    return readColumn(
      await authenticate(bearer(h)),
      Id.parse(id),
      Id.parse(column),
      Id.optional().parse(cursor),
      z.coerce.number().int().positive().parse(version),
      Id.optional().parse(before),
    );
  }
  @Post("tasks/:id/placement") @HttpCode(200) async move(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return movePlacement(await authenticate(bearer(h)), Id.parse(id), MovePlacementSchema.parse(body));
  }
}
