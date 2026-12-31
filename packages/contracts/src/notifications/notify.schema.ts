import { z } from "zod";
import { Id, Version } from "../common.ts";
export const NotificationKindSchema = z.enum(["mention", "task_change", "reminder"]);
const Channel = z.strictObject({ inApp: z.boolean(), email: z.boolean() });
export const NotificationPreferenceSchema = z.strictObject({
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Укажите действующий часовой пояс"),
  channels: z.strictObject({ mention: Channel, task_change: Channel, reminder: Channel }),
  version: Version,
});
export const UpdateNotificationPreferenceSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: NotificationPreferenceSchema.omit({ version: true }),
});
export const NotificationCardSchema = z.strictObject({
  id: Id,
  kind: NotificationKindSchema,
  projectId: Id,
  task: z.strictObject({ id: Id, key: z.string().max(80), title: z.string().max(200) }),
  messageId: Id.nullable(),
  readAt: z.iso.datetime().nullable(),
  version: Version,
  createdAt: z.iso.datetime(),
});
export const NotificationPageSchema = z.strictObject({
  notifications: z.array(NotificationCardSchema).max(50),
  unread: z.number().int().nonnegative(),
  nextCursor: Id.nullable(),
});
export const ReadNotificationSchema = z.strictObject({ commandId: Id, expectedVersion: Version });
export const MuteNotificationSchema = z.strictObject({
  commandId: Id,
  expectedVersion: Version,
  payload: z.strictObject({ projectId: Id, taskId: Id.nullable(), muted: z.boolean() }),
});
export type NotificationPreference = z.infer<typeof NotificationPreferenceSchema>;
export type UpdateNotificationPreference = z.infer<typeof UpdateNotificationPreferenceSchema>;
export type NotificationCard = z.infer<typeof NotificationCardSchema>;

export const NotificationQuerySchema = z.strictObject({ cursor: Id.optional() });
export const NotificationMuteResultSchema = z.strictObject({
  projectId: Id,
  taskId: Id.nullable(),
  muted: z.boolean(),
  version: Version,
});
export const NotificationReadResultSchema = z.strictObject({
  id: Id,
  readAt: z.iso.datetime(),
  version: Version,
});
export type MuteNotification = z.infer<typeof MuteNotificationSchema>;
export type ReadNotification = z.infer<typeof ReadNotificationSchema>;
