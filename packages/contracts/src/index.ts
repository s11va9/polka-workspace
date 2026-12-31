import { z } from "zod";
// Explicit .ts specifiers: apps/web/vite.config.ts loads this package with Node's own TypeScript
// support, which does not map .js imports to .ts files.
import { Id } from "./common.ts";
export { Id, Version, Label, LanguageSchema, type Language } from "./common.ts";
export * from "./files/upload.schema.ts";
export * from "./messages/realtime.schema.ts";
export * from "./identity/acl.schema.ts";
export * from "./identity/iam.schema.ts";
export * from "./identity/teams.schema.ts";
export * from "./identity/invites.schema.ts";
export * from "./workspace/shelves.schema.ts";
export * from "./tasks/task.schema.ts";
export * from "./tasks/subtasks.schema.ts";
export * from "./tasks/fields.schema.ts";
export * from "./tasks/links.schema.ts";
export * from "./tasks/history.schema.ts";
export * from "./views/board.schema.ts";
export * from "./views/query.schema.ts";
export * from "./inbox/personal.schema.ts";
export const ErrorSchema = z.object({ code: z.string(), message: z.string(), requestId: z.string() });
export const EventSchema = z.strictObject({
  eventId: Id,
  eventType: z.enum([
    "export.requested",
    "export.cancelled",
    "export.ready",
    "page.changed",
    "page.personal_changed",
    "document.updated",
    "document.personal_updated",
    "file.updated",
    "message.created",
    "message.edited",
    "message.deleted",
    "message.reacted",
    "task.created",
    "task.updated",
    "project.created",
    "project.updated",
    "project.members_changed",
    "project.fields_changed",
    "project.boards_changed",
    "project.views_changed",
    "personal.changed",
    "team.changed",
    "time.entry.created",
    "time.entry.corrected",
    "time.estimate.changed",
    "task.milestone.reviewed",
    "project.work_templates_changed",
    "project.recurrences_changed",
    "notification.changed",
    "invitation.created",
  ]),
  schemaVersion: z.literal(1),
  aggregateId: Id,
  aggregateVersion: z.number().int().positive(),
  organizationId: Id,
  scopeId: Id,
  actorId: Id,
  occurredAt: z.iso.datetime(),
  correlationId: Id,
  causationId: Id,
  payload: z.union([
    z.strictObject({ exportId: Id }),
    z.strictObject({ pageId: Id }),
    z.strictObject({ uploadId: Id, taskId: Id.nullable() }),
    z.strictObject({ taskId: Id }),
    z.strictObject({
      taskId: Id,
      messageId: Id,
      sequence: z.number().int().nonnegative(),
      addedMentions: z.array(Id).max(20).optional(),
    }),
    z.strictObject({ projectId: Id }),
    z.strictObject({ invitationId: Id }),
    z.strictObject({ userId: Id }),
  ]),
});
export const UploadStartSchema = z.strictObject({
  projectId: Id,
  filename: z.string().min(1).max(200),
  contentType: z.enum(["text/plain", "image/png", "image/jpeg", "application/pdf"]),
  size: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024),
});
export const UploadCompleteSchema = z.strictObject({
  parts: z
    .array(z.strictObject({ partNumber: z.number().int().min(1).max(4), etag: z.string().min(1).max(200) }))
    .min(1)
    .max(4),
});
export type DomainEvent = z.infer<typeof EventSchema>;
export { z };

export const UploadTicketSchema = z.strictObject({
  id: Id,
  partSize: z.number().int().positive(),
  parts: z
    .array(z.strictObject({ partNumber: z.number().int().positive(), url: z.url() }))
    .min(1)
    .max(4),
});
export const UploadResultSchema = z.strictObject({ id: Id, state: z.literal("pending_scan") });

export * from "./messages/chat.schema.ts";
export * from "./notifications/notify.schema.ts";

export * from "./documents/pages.schema.ts";

export * from "./documents/docversions.schema.ts";

export * from "./documents/templates.schema.ts";

export * from "./documents/comments.schema.ts";

export * from "./databases/database.schema.ts";

export * from "./databases/dbviews.schema.ts";

export * from "./planning/dates.schema.ts";

export * from "./planning/gantt.schema.ts";
export * from "./planning/milestone-reviews.schema.ts";

export * from "./time/timetrack.schema.ts";

export * from "./time/estimates.schema.ts";

export * from "./automation/templates.schema.ts";

export * from "./automation/recurrence.schema.ts";

export * from "./automation/schedules.schema.ts";

export * from "./search/search.schema.ts";

export * from "./migration/basicexport.schema.ts";
export * from "./migration/presentation.ts";

export * from "./tasks/systemstickers.schema.ts";
