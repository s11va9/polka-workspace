import { Controller, Get, Post, Headers, Param, Query, Body, HttpCode } from "@nestjs/common";
import { Id, ChatQuerySchema, ChatCommandSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { readChat, chatCommand } from "../application/chat.use-case.js";
@Controller("api/v1/tasks/:id/chat")
export class ChatController {
  @Get() async read(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Query("before") before: unknown,
    @Query("threadId") threadId: unknown,
  ) {
    return readChat(
      await authenticate(bearer(h)),
      Id.parse(id),
      ChatQuerySchema.parse({
        ...(before !== undefined ? { before: Number(before) } : {}),
        ...(threadId !== undefined ? { threadId } : {}),
      }),
    );
  }
  @Post() @HttpCode(200) async command(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return chatCommand(await authenticate(bearer(h)), Id.parse(id), ChatCommandSchema.parse(body));
  }
}
