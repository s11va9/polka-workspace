import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { z } from "@polka/contracts";
import { revokeSession } from "@polka/identity-port";
import { revokeRealtimeSession } from "../../../realtime.js";
// Called by Keycloak (OIDC Back-Channel Logout), not by the web client; not part of the public SDK.
@Controller("api/v1/auth")
export class SessionsController {
  @Post("backchannel-logout")
  @HttpCode(200)
  async backchannelLogout(@Body() body: unknown) {
    const input = z.object({ logout_token: z.string().min(1).max(16384) }).parse(body);
    const sid = await revokeSession(input.logout_token);
    revokeRealtimeSession(sid);
    return {};
  }
}
