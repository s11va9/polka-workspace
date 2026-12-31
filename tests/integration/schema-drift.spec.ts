import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, schemaDrift } from "@polka/db";
import {
  projectBoards,
  boardColumns,
  taskLinks,
  tasks,
  taskSequences,
  taskAssignees,
  taskFollowers,
  taskFieldDefinitions,
  taskFieldSchemas,
  taskFieldValues,
} from "../../apps/api/src/modules/tasks/infrastructure/schema.js";
import { savedViews } from "../../apps/api/src/modules/views/infrastructure/schema.js";
import { personalItems } from "../../apps/api/src/modules/inbox/infrastructure/schema.js";
import {
  taskConversations,
  chatMessages,
  chatReactions,
  chatReadMarkers,
} from "../../apps/api/src/modules/messages/infrastructure/schema.js";
import { uploads, uploadOperations } from "../../apps/api/src/modules/files/infrastructure/schema.js";
afterAll(async () => {
  await pool.end();
});
test.each([
  uploads,
  uploadOperations,
  taskConversations,
  chatMessages,
  chatReactions,
  chatReadMarkers,
  savedViews,
  personalItems,
  projectBoards,
  boardColumns,
  taskLinks,
  tasks,
  taskSequences,
  taskAssignees,
  taskFollowers,
  taskFieldDefinitions,
  taskFieldSchemas,
  taskFieldValues,
])("SQL migrations and the declared tasks module tables have no column drift (%#)", async (table) => {
  expect(await schemaDrift(table, pool)).toEqual([]);
});
test.each([
  ["ALTER COLUMN version TYPE bigint", "tasks.version: type"],
  // The cloned search vector depends on title; CASCADE is confined to this disposable schema.
  ["DROP COLUMN title CASCADE", "tasks.title: missing column"],
  ["ALTER COLUMN status SET DEFAULT 'doing'", "tasks.status: default differs"],
  ["ALTER COLUMN version DROP NOT NULL", "tasks.version: nullability differs"],
] as const)("detects intentional drift: %s", async (alteration, expected) => {
  const schema = "polka_drift_" + randomUUID().replaceAll("-", "");
  await pool.query(`CREATE SCHEMA "${schema}"`);
  try {
    await pool.query(`CREATE TABLE "${schema}".tasks (LIKE public.tasks INCLUDING ALL)`);
    await pool.query(`ALTER TABLE "${schema}".tasks ${alteration}`);
    expect(
      (await schemaDrift(tasks, pool, schema)).some((difference) => difference.startsWith(expected)),
    ).toBe(true);
  } finally {
    await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
  }
});
