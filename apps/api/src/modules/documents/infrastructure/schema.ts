import { sql } from "drizzle-orm";
import { customType, primaryKey, pgTable, uuid, text, bigint, integer, timestamp } from "drizzle-orm/pg-core";
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
export const pages = pgTable("pages", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id"),
  ownerId: uuid("owner_id"),
  parentId: uuid("parent_id"),
  archiveGroup: uuid("archive_group"),
  title: text("title").notNull(),
  searchBody: text("search_body").notNull().default(""),
  searchContentSeq: bigint("search_content_seq", { mode: "number" }),
  searchVector: tsvector("search_vector").generatedAlwaysAs(sql`polka_search_vector(title, '')`),
  icon: text("icon").notNull().default("page"),
  cover: text("cover").notNull().default("none"),
  position: bigint("position", { mode: "number" }).notNull().default(1024),
  version: integer("version").notNull().default(1),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const pageLinks = pgTable("page_links", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  sourceId: uuid("source_id").notNull(),
  targetId: uuid("target_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid("created_by").notNull(),
});

export const pageSearchChunks = pgTable(
  "page_search_chunks",
  {
    pageId: uuid("page_id").notNull(),
    ordinal: integer("ordinal").notNull(),
    body: text("body").notNull(),
    vector: tsvector("vector").generatedAlwaysAs(sql`polka_search_vector('', body)`),
  },
  (table) => [primaryKey({ columns: [table.pageId, table.ordinal] })],
);
