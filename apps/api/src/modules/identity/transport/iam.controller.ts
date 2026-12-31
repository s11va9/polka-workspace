import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query } from "@nestjs/common";
import {
  BrowserLanguageSchema,
  Id,
  TeamCommandSchema,
  UpdateProfileSchema,
  UpdateUserSchema,
  z,
} from "@polka/contracts";
import {
  changeTeam,
  myTeams,
  projectTeams,
  teamContacts,
  personProfile,
} from "../application/teams.use-case.js";
import { authenticate, bearer } from "@polka/identity-port";
import {
  getProfile,
  rememberBrowserLanguage,
  updateProfile,
  listUsers,
  updateUser,
  listAudit,
} from "../application/iam.use-case.js";
@Controller("api/v1")
export class IamController {
  @Get("teams") async teams(@Headers("authorization") h: unknown) {
    return myTeams(await authenticate(bearer(h)));
  }
  @Get("teams/contacts") async contacts(@Headers("authorization") h: unknown, @Query("q") q: unknown) {
    return teamContacts(await authenticate(bearer(h)), z.string().trim().max(120).default("").parse(q));
  }
  @Post("teams") @HttpCode(200) async changeTeam(
    @Headers("authorization") h: unknown,
    @Body() body: unknown,
  ) {
    return changeTeam(await authenticate(bearer(h)), TeamCommandSchema.parse(body));
  }
  @Get("projects/:id/teams") async projectTeams(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
  ) {
    return projectTeams(await authenticate(bearer(h)), Id.parse(id));
  }
  @Get("people/:id") async person(@Headers("authorization") h: unknown, @Param("id") id: unknown) {
    return personProfile(await authenticate(bearer(h)), Id.parse(id));
  }
  @Get("me") async me(@Headers("authorization") h: unknown) {
    return getProfile(await authenticate(bearer(h)));
  }
  @Post("me/browser-language") @HttpCode(200) async browserLanguage(
    @Headers("authorization") h: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return rememberBrowserLanguage(actor, BrowserLanguageSchema.parse(body).language);
  }
  @Patch("me") async updateMe(@Headers("authorization") h: unknown, @Body() body: unknown) {
    const actor = await authenticate(bearer(h));
    return updateProfile(actor, UpdateProfileSchema.parse(body));
  }
  // Administration: accounts and the journal only; project content is never reachable from here.
  @Get("admin/users") async users(@Headers("authorization") h: unknown) {
    return listUsers(await authenticate(bearer(h)));
  }
  @Patch("admin/users/:id") async updateUser(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() body: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return updateUser(actor, Id.parse(id), UpdateUserSchema.parse(body));
  }
  @Get("admin/audit") async audit(
    @Headers("authorization") h: unknown,
    @Query("cursor") cursor: unknown,
    @Query("limit") limit: unknown,
  ) {
    const actor = await authenticate(bearer(h));
    return listAudit(
      actor,
      z.string().max(64).optional().parse(cursor),
      z.coerce.number().int().min(1).max(200).default(50).parse(limit),
    );
  }
}
