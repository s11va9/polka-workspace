import { pgTable, uuid, text, jsonb, integer, timestamp } from "drizzle-orm/pg-core";
export const savedViews = pgTable("saved_views", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id").notNull(),
  ownerId: uuid("owner_id").notNull(),
  name: text("name").notNull(),
  visibility: text("visibility").notNull(),
  boardId: uuid("board_id"),
  spec: jsonb("spec").notNull(),
  layout: jsonb("layout").notNull(),
  version: integer("version").notNull().default(1),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
