import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import {
  CreateTaskSchema,
  UpdateTaskSchema,
  FollowTaskSchema,
  TaskRef,
  Id,
  ChecklistCommandSchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listTasks, getTask, createTask, updateTask, followTask } from "../application/tasks.use-case.js";
import { getTaskStructure, editChecklist } from "../application/subtasks.use-case.js";
@Controller("api/v1/tasks")
export class TasksController {
  @Get() async list(@Headers("authorization") h: unknown, @Query("projectId") id: unknown) {
    const actor = await authenticate(bearer(h));
    return listTasks(actor, Id.parse(id));
  }
  // The task card by UUID or key (PLK-142).
  @Get(":id") async get(@Headers("authorization") h: unknown, @Param("id") ref: unknown) {
    const actor = await authenticate(bearer(h));
    return getTask(actor, TaskRef.parse(ref));
  }
  @Post() async create(@Headers("authorization") h: unknown, @Body() body: unknown) {
    const actor = await authenticate(bearer(h));
    return createTask(actor, CreateTaskSchema.parse(body));
  }
  @Patch(":id") async update(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return updateTask(actor, Id.parse(id), UpdateTaskSchema.parse(body));
  }
  @Get(":id/structure") async structure(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return getTaskStructure(await authenticate(bearer(h)), TaskRef.parse(id));
  }
  @Post(":id/checklist") @HttpCode(200) async checklist(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return editChecklist(await authenticate(bearer(h)), Id.parse(id), ChecklistCommandSchema.parse(body));
  }
  @Post(":id/followers") @HttpCode(200) async follow(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return followTask(actor, Id.parse(id), FollowTaskSchema.parse(body));
  }
}
