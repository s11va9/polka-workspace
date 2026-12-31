import { Body, Controller, Get, Headers, Param, Post, Query, Res, HttpCode } from "@nestjs/common";
type ExportReply = {
  header(name: string, value: string | number): ExportReply;
  send(body: unknown): unknown;
};
import { Id, ExportCreateSchema, ExportCancelSchema, ExportTargetSchema } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  createExport,
  getExport,
  listExports,
  cancelExport,
  downloadExport,
} from "../application/basicexport.use-case.js";
@Controller("api/v1/exports")
export class ExportsController {
  @Post() @HttpCode(202) async create(@Headers("authorization") h: unknown, @Body() input: unknown) {
    return createExport(await authenticate(bearer(h)), ExportCreateSchema.parse(input));
  }
  @Get() async list(@Headers("authorization") h: unknown, @Query() query: unknown) {
    return listExports(await authenticate(bearer(h)), ExportTargetSchema.parse(query));
  }
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getExport(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post(":id/cancel") @HttpCode(200) async cancel(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() input: unknown,
  ) {
    return cancelExport(await authenticate(bearer(h)), Id.parse(id), ExportCancelSchema.parse(input));
  }
  @Get(":id/download") async download(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Res() reply: ExportReply,
  ) {
    const file = await downloadExport(await authenticate(bearer(h)), Id.parse(id));
    return reply
      .header("Content-Type", file.type)
      .header("Content-Language", file.language)
      .header(
        "Content-Disposition",
        `attachment; filename="${file.filename}"; filename*=UTF-8''${encodeURIComponent(file.localizedFilename)}`,
      )
      .header("Content-Length", file.size)
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(file.body);
  }
}
