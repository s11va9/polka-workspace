import { Controller, Get, Post, Patch, Headers, Param, Query, Body, HttpCode } from "@nestjs/common";
import {
  Id,
  WorkTemplateSaveSchema,
  WorkTemplateUpdateSchema,
  WorkTemplateApplySchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  listWorkTemplates,
  readWorkTemplate,
  saveWorkTemplate,
  updateWorkTemplate,
  applyWorkTemplate,
} from "../application/templates.use-case.js";
@Controller("api/v1")
export class WorkTemplatesController {
  @Get("projects/:id/work-templates") list(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Query("cursor") cursor?: string,
  ) {
    return authenticate(bearer(h)).then((a) =>
      listWorkTemplates(a, Id.parse(id), cursor ? Id.parse(cursor) : undefined),
    );
  }
  @Post("projects/:id/work-templates") @HttpCode(200) save(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then((a) =>
      saveWorkTemplate(a, Id.parse(id), WorkTemplateSaveSchema.parse(v)),
    );
  }
  @Get("work-templates/:id") read(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Query("revisionId") revisionId?: string,
  ) {
    return authenticate(bearer(h)).then((a) =>
      readWorkTemplate(a, Id.parse(id), revisionId ? Id.parse(revisionId) : undefined),
    );
  }
  @Patch("work-templates/:id") update(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then((a) =>
      updateWorkTemplate(a, Id.parse(id), WorkTemplateUpdateSchema.parse(v)),
    );
  }
  @Post("work-templates/:id/apply") @HttpCode(200) apply(
    @Headers("authorization") h: string | undefined,
    @Param("id") id: string,
    @Body() v: unknown,
  ) {
    return authenticate(bearer(h)).then((a) =>
      applyWorkTemplate(a, Id.parse(id), WorkTemplateApplySchema.parse(v)),
    );
  }
}
