import { pgTable, uuid, text, boolean, integer, timestamp, primaryKey } from "drizzle-orm/pg-core";
export const personalItems = pgTable(
  "personal_items",
  {
    userId: uuid("user_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    projectId: uuid("project_id"),
    kind: text("kind").notNull(),
    targetId: uuid("target_id").notNull(),
    favorite: boolean("favorite").notNull().default(false),
    recentAt: timestamp("recent_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind, t.targetId] })],
);
