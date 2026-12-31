import { z } from "zod";
import { Id } from "../common.ts";
// Presence is ephemeral and never carries names or content. Identity comes from the handshake.
export const PresenceCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("presence"), scopeId: Id }),
  z.strictObject({ type: z.literal("presence_leave") }),
]);
export const PresenceFrameSchema = z.strictObject({
  type: z.literal("presence"),
  scopeId: Id,
  userIds: z.array(Id).max(200),
  total: z.number().int().nonnegative(),
});
