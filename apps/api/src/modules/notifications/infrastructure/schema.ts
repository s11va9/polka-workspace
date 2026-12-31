import {
  pgTable,
  uuid,
  text,
  integer,
  timestamp,
  boolean,
  jsonb,
  date,
  primaryKey,
} from "drizzle-orm/pg-core";
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id").notNull(),
  taskId: uuid("task_id").notNull(),
  messageId: uuid("message_id"),
  kind: text("kind").notNull(),
  effectKey: text("effect_key").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id").primaryKey(),
  timezone: text("timezone").notNull().default("UTC"),
  channels: jsonb("channels").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const notificationMutes = pgTable("notification_mutes", {
  id: uuid("id").primaryKey(),
  userId: uuid("user_id").notNull(),
  projectId: uuid("project_id").notNull(),
  taskId: uuid("task_id"),
  muted: boolean("muted").notNull(),
  version: integer("version").notNull().default(1),
});
export const notificationDeliveries = pgTable("notification_deliveries", {
  id: uuid("id").primaryKey(),
  notificationId: uuid("notification_id").notNull(),
  channel: text("channel").notNull(),
  state: text("state").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  leaseToken: uuid("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  retryAt: timestamp("retry_at", { withTimezone: true }),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const notificationReminderReceipts = pgTable(
  "notification_reminder_receipts",
  {
    userId: uuid("user_id").notNull(),
    taskId: uuid("task_id").notNull(),
    dueDate: date("due_date").notNull(),
    localDay: date("local_day").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.taskId, t.dueDate, t.localDay] })],
);
