import {
  customType,
  boolean,
  numeric,
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  date,
  timestamp,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
// Declarations of the tables the tasks module owns; tests/integration/schema-drift.spec.ts compares
// them with the SQL migrations.
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archiveGroup: uuid("archive_group"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deleteGroup: uuid("delete_group"),
  boardId: uuid("board_id").notNull(),
  columnId: uuid("column_id").notNull(),
  boardRank: numeric("board_rank", { precision: 30, scale: 12 }).notNull(),
  cover: text("cover"),
  parentId: uuid("parent_id"),
  completionPolicy: text("completion_policy").notNull().default("block"),
  title: text("title").notNull(),
  status: text("status").notNull().default("todo"),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // Set by the tasks_assign_number trigger when an insert brings none.
  number: bigint("number", { mode: "number" }).notNull(),
  description: jsonb("description"),
  searchBody: text("search_body").generatedAlwaysAs(
    sql`polka_rich_plaintext(COALESCE(description, '{}'::jsonb))`,
  ),
  searchVector: tsvector("search_vector").generatedAlwaysAs(
    sql`polka_search_vector(title, polka_rich_plaintext(COALESCE(description, '{}'::jsonb)))`,
  ),
  type: text("type").notNull().default("task"),
  priority: text("priority").notNull().default("none"),
  dueDate: date("due_date", { mode: "string" }),
  startDate: date("start_date", { mode: "string" }),
  milestone: boolean("milestone").notNull().default(false),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const taskSequences = pgTable("task_sequences", {
  organizationId: uuid("organization_id").primaryKey(),
  prefix: text("prefix").notNull().default("PLK"),
  lastNumber: bigint("last_number", { mode: "number" }).notNull().default(0),
});
const people = (name: string) =>
  pgTable(
    name,
    {
      taskId: uuid("task_id").notNull(),
      userId: uuid("user_id").notNull(),
      addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (t) => [primaryKey({ columns: [t.taskId, t.userId] })],
  );
export const taskAssignees = people("task_assignees");
export const taskFollowers = people("task_followers");

// F-011: custom fields of a project and their values on tasks.
export const taskFieldDefinitions = pgTable("task_field_definitions", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  projectId: uuid("project_id").notNull(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  options: jsonb("options")
    .notNull()
    .default(sql`'[]'::jsonb`),
  showOnCard: boolean("show_on_card").notNull().default(false),
  position: integer("position").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
export const taskFieldSchemas = pgTable("task_field_schemas", {
  projectId: uuid("project_id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  version: integer("version").notNull(),
});
export const taskFieldValues = pgTable(
  "task_field_values",
  {
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id").notNull(),
    fieldId: uuid("field_id").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.fieldId] })],
);
export const taskChecklistItems = pgTable("task_checklist_items", {
  id: uuid("id").primaryKey(),
  taskId: uuid("task_id").notNull(),
  text: text("text").notNull(),
  done: boolean("done").notNull().default(false),
  position: integer("position").notNull(),
  assigneeId: uuid("assignee_id"),
  dueDate: date("due_date", { mode: "string" }),
});

export const taskLinks = pgTable("task_links", {
  id: uuid("id").primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  sourceId: uuid("source_id").notNull(),
  kind: text("kind").notNull(),
  targetTaskId: uuid("target_task_id"),
  targetPageId: uuid("target_page_id"),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const projectBoards = pgTable("project_boards", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull(),
  organizationId: uuid("organization_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  version: integer("version").notNull().default(1),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
export const boardColumns = pgTable("board_columns", {
  id: uuid("id").primaryKey(),
  projectId: uuid("project_id").notNull(),
  boardId: uuid("board_id").notNull(),
  name: text("name").notNull(),
  position: integer("position").notNull(),
  state: text("state").notNull(),
  tone: text("tone").notNull(),
  version: integer("version").notNull().default(1),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});
