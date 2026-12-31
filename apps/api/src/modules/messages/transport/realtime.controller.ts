import { Controller, Get, Headers } from "@nestjs/common";
import { DomainError } from "@polka/kernel";
import { authenticate, bearer } from "../../identity/index.js";
import { realtimeStats } from "../../../realtime.js";
// Operational telemetry only; contains counts/UUIDs, no titles, bodies, tokens or identities.
@Controller("health")
export class RealtimeController {
  @Get("realtime") async stats(@Headers("authorization") h: unknown) {
    const a = await authenticate(bearer(h));
    if (a.globalRole === "user") throw new DomainError("forbidden", 403, "Требуется роль администратора");
    return realtimeStats();
  }
}
