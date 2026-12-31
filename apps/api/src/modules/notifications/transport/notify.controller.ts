import { DomainError } from "@polka/kernel";
import { notificationDeliveryStats } from "@polka/notification-delivery";
import { Controller, Get, Post, Body, Headers, Param, Query, HttpCode } from "@nestjs/common";
import {
  Id,
  NotificationQuerySchema,
  ReadNotificationSchema,
  UpdateNotificationPreferenceSchema,
  MuteNotificationSchema,
} from "@polka/contracts";
import { authenticate, bearer } from "../../identity/index.js";
import {
  readNotifications,
  readNotification,
  readPreference,
  updatePreference,
  readMutes,
  setMute,
} from "../application/notify.use-case.js";
@Controller("api/v1/me/notifications")
export class NotificationsController {
  @Get() async list(@Headers("authorization") h: unknown, @Query() query: unknown) {
    const q = NotificationQuerySchema.parse(query);
    return readNotifications(await authenticate(bearer(h)), q.cursor);
  }
  @Get("preferences") async preferences(@Headers("authorization") h: unknown) {
    return readPreference(await authenticate(bearer(h)));
  }
  @Post("preferences") @HttpCode(200) async update(
    @Headers("authorization") h: unknown,
    @Body() input: unknown,
  ) {
    return updatePreference(await authenticate(bearer(h)), UpdateNotificationPreferenceSchema.parse(input));
  }
  @Get("mutes/:project") async mutes(
    @Headers("authorization") h: unknown,
    @Param("project") project: unknown,
  ) {
    return readMutes(await authenticate(bearer(h)), Id.parse(project));
  }
  @Post("mutes") @HttpCode(200) async mute(@Headers("authorization") h: unknown, @Body() input: unknown) {
    return setMute(await authenticate(bearer(h)), MuteNotificationSchema.parse(input));
  }
  @Post(":id/read") @HttpCode(200) async read(
    @Headers("authorization") h: unknown,
    @Param("id") id: unknown,
    @Body() input: unknown,
  ) {
    return readNotification(await authenticate(bearer(h)), Id.parse(id), ReadNotificationSchema.parse(input));
  }
}

@Controller("health")
export class NotificationHealthController {
  @Get("notifications") async stats(@Headers("authorization") h: unknown) {
    const actor = await authenticate(bearer(h));
    if (actor.globalRole === "user") throw new DomainError("forbidden", 403, "Требуется роль администратора");
    return notificationDeliveryStats();
  }
}
