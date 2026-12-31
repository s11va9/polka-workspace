import { Controller, Get, Post, Body, Headers, Param, Query } from "@nestjs/common";
import {
  Id,
  TemplateQuerySchema,
  SaveTemplateSchema,
  PageFromTemplateSchema,
  CancelTemplateCloneSchema,
  ContinueTemplateCloneSchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  listTemplates,
  getTemplate,
  saveTemplate,
  createFromTemplate,
  templateClone,
  continueTemplateClone,
  cancelTemplateClone,
} from "../application/templates.use-case.js";
@Controller("api/v1")
export class TemplatesController {
  @Get("page-templates") async list(@Headers("authorization") h: unknown, @Query() q: unknown) {
    return listTemplates(await authenticate(bearer(h)), TemplateQuerySchema.parse(q));
  }
  @Get("page-templates/:id") async get(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getTemplate(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post("pages/:id/templates") async save(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return saveTemplate(await authenticate(bearer(h)), Id.parse(id), SaveTemplateSchema.parse(b));
  }
  @Post("pages/from-template") async create(@Headers("authorization") h: unknown, @Body() b: unknown) {
    return createFromTemplate(await authenticate(bearer(h)), PageFromTemplateSchema.parse(b));
  }
  @Get("page-template-clones/:id") async clone(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
  ) {
    return templateClone(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post("page-template-clones/:id/continue") async resume(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    ContinueTemplateCloneSchema.parse(b);
    return continueTemplateClone(actor, Id.parse(id));
  }
  @Post("page-template-clones/:id/cancel") async cancel(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() b: unknown,
  ) {
    return cancelTemplateClone(
      await authenticate(bearer(h)),
      Id.parse(id),
      CancelTemplateCloneSchema.parse(b).commandId,
    );
  }
}
