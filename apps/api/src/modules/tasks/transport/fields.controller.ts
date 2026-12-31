import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { CreateFieldSchema, UpdateFieldSchema, OrderFieldsSchema, Id } from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import { listFields, createField, updateField, orderFields } from "../application/fields.use-case.js";
// F-011: the custom fields of a project. Values are set through PATCH /api/v1/tasks/:id.
@Controller("api/v1/projects")
export class FieldsController {
  @Get(":id/fields") async list(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return listFields(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post(":id/fields") async create(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return createField(await authenticate(bearer(h)), Id.parse(id), CreateFieldSchema.parse(body));
  }
  @Patch(":id/fields/:fieldId") async update(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("fieldId") fieldId: unknown,
    @Body() body: unknown,
  ) {
    return updateField(
      await authenticate(bearer(h)),
      Id.parse(id),
      Id.parse(fieldId),
      UpdateFieldSchema.parse(body),
    );
  }
  @Post(":id/field-order") @HttpCode(200) async order(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    return orderFields(await authenticate(bearer(h)), Id.parse(id), OrderFieldsSchema.parse(body));
  }
}
