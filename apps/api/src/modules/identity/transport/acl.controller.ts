import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post } from "@nestjs/common";
import { Id, UpdateMemberSchema, RemoveMemberSchema, AssignManagerSchema } from "@polka/contracts";
import { authenticate, bearer } from "@polka/identity-port";
import {
  listMembers,
  updateMember,
  removeMember,
  listUnmanagedProjects,
  assignManager,
} from "../application/acl.use-case.js";
@Controller("api/v1")
export class AclController {
  @Get("projects/:id/members") async members(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return listMembers(await authenticate(bearer(h)), Id.parse(id));
  }
  @Patch("projects/:id/members/:userId") async update(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("userId") userId: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return updateMember(actor, Id.parse(id), Id.parse(userId), UpdateMemberSchema.parse(body));
  }
  @Post("projects/:id/members/:userId/remove") @HttpCode(200) async remove(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("userId") userId: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return removeMember(actor, Id.parse(id), Id.parse(userId), RemoveMemberSchema.parse(body));
  }
  @Get("admin/projects/unmanaged") async unmanaged(@Headers("authorization") h: unknown) {
    return listUnmanagedProjects(await authenticate(bearer(h)));
  }
  @Post("admin/projects/:id/manager") @HttpCode(200) async assign(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return assignManager(actor, Id.parse(id), AssignManagerSchema.parse(body));
  }
}
