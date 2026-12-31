import { Body, Controller, Get, Headers, Param, Post, Query, Res } from "@nestjs/common";
type DownloadReply = { header(name: string, value: string): DownloadReply; send(bytes: Buffer): unknown };
import {
  FileUploadIntentSchema,
  FileCompleteIntentSchema,
  FileMutationIntentSchema,
  Id,
  z,
} from "@polka/contracts";
import { createS3Storage } from "@polka/file-storage";
import { authenticate, bearer } from "../../identity/index.js";
import {
  startUpload,
  completeUpload,
  mutateFile,
  getFile,
  listFiles,
  listPageFiles,
  downloadFile,
} from "../application/upload.use-case.js";
const store = createS3Storage(process.env);
const ListQuery = z
  .strictObject({
    projectId: Id.optional(),
    pageId: Id.optional(),
    taskId: Id.optional(),
    cursor: Id.optional(),
  })
  .refine((q) => (q.pageId ? !q.projectId && !q.taskId : !!q.projectId));
@Controller("api/v1/uploads")
export class UploadsController {
  @Post() async start(@Headers("authorization") h: unknown, @Body() raw: unknown) {
    return startUpload(store, await authenticate(bearer(h)), FileUploadIntentSchema.parse(raw));
  }
  @Get() async list(@Headers("authorization") h: unknown, @Query() raw: unknown) {
    const q = ListQuery.parse(raw);
    const actor = await authenticate(bearer(h));
    return q.pageId
      ? listPageFiles(actor, q.pageId, q.cursor)
      : listFiles(actor, q.projectId!, q.taskId ?? null, q.cursor);
  }
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") raw: unknown) {
    return getFile(await authenticate(bearer(h)), Id.parse(raw));
  }
  @Post(":id/complete") async complete(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() raw: unknown,
  ) {
    return completeUpload(
      store,
      await authenticate(bearer(h)),
      Id.parse(id),
      FileCompleteIntentSchema.parse(raw),
    );
  }
  @Post(":id/abort") async abort(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() raw: unknown,
  ) {
    return mutateFile(
      await authenticate(bearer(h)),
      Id.parse(id),
      FileMutationIntentSchema.parse(raw),
      "abort",
    );
  }
  @Post(":id/delete") async remove(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() raw: unknown,
  ) {
    return mutateFile(
      await authenticate(bearer(h)),
      Id.parse(id),
      FileMutationIntentSchema.parse(raw),
      "delete",
    );
  }
  @Get(":id/content") async download(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Res() reply: DownloadReply,
  ) {
    const { file, bytes } = await downloadFile(store, await authenticate(bearer(h)), Id.parse(id));
    // Never render user-controlled HTML/SVG inline; use download attachment even for images/PDF.
    return reply
      .header("Content-Type", "application/octet-stream")
      .header("Content-Length", String(bytes.length))
      .header(
        "Content-Disposition",
        `attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/[!'()*]/gu, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`,
      )
      .header("Cache-Control", "private, no-store")
      .header("X-Content-Type-Options", "nosniff")
      .send(Buffer.from(bytes));
  }
}
