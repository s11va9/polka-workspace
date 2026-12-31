import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  z,
  FieldDefinitionSchema,
  type FieldDefinition,
  type CreateField,
  type UpdateField,
  type OrderFields,
  type FieldValue,
  type TaskFieldValue,
} from "@polka/contracts";
import { requireProject, memberAccess, journal } from "../../identity/index.js";
import { idempotent, emit, assertVersion } from "../../../commands.js";
import * as fields from "../infrastructure/fields.repository.js";
import { fieldValue, newPeople, firstOptions, nextOptions, assertFieldLimits } from "../domain/fields.js";
import { persons } from "./people.js";
// F-011: custom fields. The schema of a project changes under manage_structure, one change at a time
// per project; values change inside the task's own update command under edit_fields.
type Db = typeof pool | PoolClient;
const notFound = () => new DomainError("not_found", 404, "Поле не найдено");
const conflict = (message: string) => new DomainError("conflict", 409, message);
const view = (row: fields.FieldRow): FieldDefinition =>
  FieldDefinitionSchema.parse({
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    type: row.type,
    showOnCard: row.show_on_card,
    position: row.position,
    archived: row.archived,
    version: row.version,
    options: row.options,
  });
async function lockSchema(c: PoolClient, projectId: string) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:task-fields:" + projectId]);
}
// History, the administrators' journal (no names or content) and the event that refreshes open views.
async function recordSchema(
  c: PoolClient,
  actor: Actor,
  commandId: string,
  projectId: string,
  change: "created" | "updated" | "reordered",
  aggregateId: string,
  before: unknown,
  after: unknown,
) {
  const version = await fields.bumpSchema(c, actor.organizationId, projectId);
  await c.query(
    "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
    [
      randomUUID(),
      actor.organizationId,
      projectId,
      actor.id,
      "task_field." + change,
      aggregateId,
      JSON.stringify(before),
      JSON.stringify(after),
    ],
  );
  await journal(c, {
    organizationId: actor.organizationId,
    actor,
    action: change === "reordered" ? "project.fields_reordered" : "project.field_" + change,
    objectType: "project",
    objectId: projectId,
    correlationId: commandId,
  });
  await emit(
    c,
    actor,
    {
      eventType: "project.fields_changed",
      aggregateId: projectId,
      aggregateVersion: version,
      scopeId: projectId,
      payload: { projectId },
    },
    commandId,
  );
}
export async function listFields(actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "read");
  return (await fields.list(pool, actor.organizationId, projectId)).map(view);
}
export async function createField(actor: Actor, projectId: string, input: CreateField) {
  return transaction((c) => createFieldWithin(c, actor, projectId, input));
}
// Caller owns commit/rollback and final session guard. Same canonical command as REST.
export async function createFieldWithin(c: PoolClient, actor: Actor, projectId: string, input: CreateField) {
  await lockSchema(c, projectId);
  await requireProject(actor, projectId, "manage_structure", c);
  return idempotent(
    c,
    actor,
    "task_field.create",
    input.commandId,
    { projectId, ...input },
    FieldDefinitionSchema,
    async () => {
      const p = input.payload;
      if (await fields.nameTaken(c, projectId, p.name, null))
        throw conflict("В проекте уже есть поле с таким названием");
      const n = await fields.counts(c, projectId);
      assertFieldLimits(n.active + 1, n.total + 1);
      const created = view(
        await fields.insert(c, {
          id: randomUUID(),
          organizationId: actor.organizationId,
          projectId,
          name: p.name,
          type: p.type,
          options: firstOptions(p.type, p.options, randomUUID),
          showOnCard: p.showOnCard ?? false,
          createdBy: actor.id,
        }),
      );
      await recordSchema(c, actor, input.commandId, projectId, "created", created.id, null, created);
      return created;
    },
  );
}

// Renaming, showing on cards, options and the archive never touch values: an archived field hides
// them and returns them unchanged when restored.
export async function updateField(actor: Actor, projectId: string, fieldId: string, input: UpdateField) {
  return transaction(async (c) => {
    await lockSchema(c, projectId);
    await requireProject(actor, projectId, "manage_structure", c);
    const row = await fields.find(c, actor.organizationId, projectId, fieldId, true);
    if (!row) throw notFound();
    return idempotent(
      c,
      actor,
      "task_field.update",
      input.commandId,
      { projectId, fieldId, ...input },
      FieldDefinitionSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        const p = input.payload;
        const change = {
          name: p.name ?? row.name,
          showOnCard: p.showOnCard ?? row.show_on_card,
          archived: p.archived ?? row.archived,
          options: p.options ? nextOptions(row.type, row.options, p.options, randomUUID) : row.options,
        };
        if (!change.archived && (change.name !== row.name || row.archived))
          if (await fields.nameTaken(c, projectId, change.name, row.id))
            throw conflict("В проекте уже есть поле с таким названием");
        if (row.archived && !change.archived) {
          const n = await fields.counts(c, projectId);
          assertFieldLimits(n.active + 1, n.total);
        }
        const before = view(row);
        const after = view(await fields.update(c, row, change));
        await recordSchema(c, actor, input.commandId, projectId, "updated", row.id, before, after);
        return after;
      },
    );
  });
}
export async function orderFields(actor: Actor, projectId: string, input: OrderFields) {
  return transaction(async (c) => {
    await lockSchema(c, projectId);
    await requireProject(actor, projectId, "manage_structure", c);
    return idempotent(
      c,
      actor,
      "task_field.order",
      input.commandId,
      { projectId, ...input },
      z.array(FieldDefinitionSchema),
      async () => {
        const rows = await fields.list(c, actor.organizationId, projectId, true);
        const ids = input.payload.fieldIds;
        if (ids.length !== rows.length || rows.some((r) => !ids.includes(r.id)))
          throw conflict("Порядок должен включать каждое поле проекта ровно один раз");
        await fields.reorder(c, projectId, ids);
        const before = rows.map(view);
        const after = (await fields.list(c, actor.organizationId, projectId)).map(view);
        await recordSchema(c, actor, input.commandId, projectId, "reordered", projectId, before, after);
        return after;
      },
    );
  });
}
// Values of a task inside its update command: the task row is locked and the actor's edit_fields is
// checked. Every value is checked against the type of its field; a field or an option in the archive
// takes no new values.
export async function setTaskFields(
  c: PoolClient,
  task: { id: string; project_id: string },
  wanted: Record<string, FieldValue | null>,
) {
  const ids = Object.keys(wanted);
  const definitions = await fields.findForValues(c, task.project_id, ids);
  const current = new Map((await fields.valuesOf(c, [task.id], false)).map((v) => [v.field_id, v.value]));
  const changes: [string, FieldValue | null][] = [];
  const added: string[] = [];
  for (const id of ids) {
    const field = definitions.find((d) => d.id === id);
    if (!field) throw new DomainError("not_found", 404, "Поле не найдено в проекте задачи");
    if (field.archived) throw conflict(`Поле «${field.name}» в архиве: значения не меняются`);
    const value = wanted[id] ?? null;
    const next = value === null ? null : fieldValue(field, value, current.get(id));
    added.push(...newPeople(field, next, current.get(id)));
    changes.push([id, next]);
  }
  // A person field names someone who does the work or answers for it: a manager or a member who can
  // read the project when chosen. Someone who leaves later stays and is shown as no longer in it.
  const access = await memberAccess(task.project_id, added, c, true);
  for (const id of added) {
    const person = access.get(id);
    if (!person || person.role === "guest" || !person.capabilities.includes("read"))
      throw conflict("В поле можно выбрать только участника проекта");
  }
  for (const [id, value] of changes) await fields.setValue(c, task.project_id, task.id, id, value);
}
// Stored values for task views, with the name and activity of the people in person fields.
export async function fieldViews(
  db: Db,
  actor: Actor,
  projectId: string,
  taskIds: readonly string[],
  stickersOnly: boolean,
) {
  const rows = await fields.valuesOf(db, taskIds, stickersOnly);
  const ids = rows.flatMap((r) => (r.type === "person" && typeof r.value === "string" ? [r.value] : []));
  const person = ids.length ? await persons(db, actor, projectId, ids) : undefined;
  const result = new Map<string, TaskFieldValue[]>();
  for (const r of rows) {
    const list = result.get(r.task_id) ?? [];
    result.set(r.task_id, list);
    list.push({
      fieldId: r.field_id,
      value: r.value,
      ...(person && r.type === "person" && typeof r.value === "string" ? { person: person(r.value) } : {}),
    });
  }
  return result;
}
