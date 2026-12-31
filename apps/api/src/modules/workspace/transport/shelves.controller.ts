import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { CreateProjectSchema, UpdateProjectSchema, ShelfOrderSchema, Id } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { projectTaskSummaries } from "../../tasks/index.js";
import { listProjects, createProject, updateProject, orderShelf } from "../application/shelves.use-case.js";
@Controller("api/v1/projects")
export class ShelvesController {
  @Get() async list(@Headers("authorization") h: unknown) {
    return listProjects(await authenticate(bearer(h)));
  }
  @Post() async create(@Headers("authorization") h: unknown, @Body() body: unknown) {
    const actor = await authenticate(bearer(h));
    return createProject(actor, CreateProjectSchema.parse(body));
  }
  @Patch(":id") async update(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return updateProject(actor, Id.parse(id), UpdateProjectSchema.parse(body));
  }
}
@Controller("api/v1/shelf")
export class ShelfOrderController {
  @Get("summaries") async summaries(@Headers("authorization") h: unknown) {
    return projectTaskSummaries(await authenticate(bearer(h)));
  }
  @Post("order") @HttpCode(200) async order(@Headers("authorization") h: unknown, @Body() body: unknown) {
    const actor = await authenticate(bearer(h));
    return orderShelf(actor, ShelfOrderSchema.parse(body));
  }
}
