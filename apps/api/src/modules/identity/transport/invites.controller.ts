import { Body, Controller, Get, Headers, HttpCode, Param, Post } from "@nestjs/common";
import { CreateInvitationSchema, DecideInvitationSchema, Id, RevokeInvitationSchema } from "@polka/contracts";
import { authenticate, bearer } from "@polka/identity-port";
import {
  acceptInvitation,
  accountRequests,
  createInvitation,
  declineInvitation,
  listProjectInvitations,
  myInvitations,
  revokeInvitation,
} from "../application/invites.use-case.js";
// F-093. Answering happens only through these commands; opening /invitations in the browser never
// accepts anything by itself.
@Controller("api/v1")
export class InvitesController {
  @Post("projects/:id/invitations") async create(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return createInvitation(actor, Id.parse(id), CreateInvitationSchema.parse(body));
  }
  @Get("projects/:id/invitations") async list(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
  ) {
    return listProjectInvitations(await authenticate(bearer(h)), Id.parse(id));
  }
  @Post("projects/:id/invitations/:invitationId/revoke") @HttpCode(200) async revoke(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Param("invitationId") invitationId: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return revokeInvitation(actor, Id.parse(id), Id.parse(invitationId), RevokeInvitationSchema.parse(body));
  }
  @Get("invitations") async mine(@Headers("authorization") h: unknown) {
    return myInvitations(await authenticate(bearer(h)));
  }
  @Post("invitations/:id/accept") @HttpCode(200) async accept(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return acceptInvitation(actor, Id.parse(id), DecideInvitationSchema.parse(body));
  }
  @Post("invitations/:id/decline") @HttpCode(200) async decline(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return declineInvitation(actor, Id.parse(id), DecideInvitationSchema.parse(body));
  }
  @Get("admin/account-requests") async requests(@Headers("authorization") h: unknown) {
    return accountRequests(await authenticate(bearer(h)));
  }
}
