import { sql } from "drizzle-orm";
import { pgTable, uuid, integer, text, timestamp, primaryKey } from "drizzle-orm/pg-core";
export const taskConversations = pgTable("task_conversations", {
  taskId: uuid("task_id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id").notNull(),
  version: integer("version").notNull().default(1),
  lastSequence: integer("last_sequence").notNull().default(0),
});
export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").primaryKey(),
  taskId: uuid("task_id").notNull(),
  authorId: uuid("author_id").notNull(),
  clientMessageId: uuid("client_message_id").notNull(),
  fingerprint: text("fingerprint").notNull(),
  sequence: integer("sequence").notNull(),
  text: text("text").notNull(),
  mentions: uuid("mentions")
    .array()
    .notNull()
    .default(sql`'{}'::uuid[]`),
  replyTo: uuid("reply_to"),
  rootId: uuid("root_id"),
  version: integer("version").notNull().default(1),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  editedAt: timestamp("edited_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const chatReactions = pgTable(
  "chat_reactions",
  {
    messageId: uuid("message_id").notNull(),
    userId: uuid("user_id").notNull(),
    emoji: text("emoji").notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId, t.emoji] })],
);
export const chatReadMarkers = pgTable(
  "chat_read_markers",
  {
    taskId: uuid("task_id").notNull(),
    userId: uuid("user_id").notNull(),
    sequence: integer("sequence").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId] })],
);
