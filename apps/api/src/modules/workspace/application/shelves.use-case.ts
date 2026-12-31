import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { ProjectSchema, z, type CreateProject, type ShelfOrder, type UpdateProject } from "@polka/contracts";
import {
  addCreatorAsManager,
  capabilities,
  journal,
  lockActor,
  readableProjects,
  requireProject,
  type ProjectAccess,
} from "../../identity/index.js";
import { countTasks, initializeProjectDefaults } from "../../tasks/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import { assertCanCreateProject, assertProjectChange } from "../domain/shelves.js";
type ProjectRow = { id: string; name: string; version: number; archived: boolean; sort_key?: number | null };
const project = (row: ProjectRow, access: ProjectAccess, taskCount: number) =>
  ProjectSchema.parse({
    id: row.id,
    name: row.name,
    taskCount,
    role: access.role,
    capabilities: access.capabilities,
    archived: row.archived,
    version: row.version,
  });
// The shelf: only projects the person can read through an active membership, no company overview.
// Counts are taken only for those projects.
export async function listProjects(actor: Actor) {
  const readable = await readableProjects(actor);
  const ids = [...readable.keys()];
  if (!ids.length) return [];
  const [rows, counts] = await Promise.all([
    pool.query<ProjectRow>(
      "SELECT p.id,p.name,p.version,p.archived_at IS NOT NULL AS archived,s.sort_key FROM projects p LEFT JOIN shelf_entries s ON s.project_id=p.id AND s.user_id=$3 WHERE p.organization_id=$1 AND p.id=ANY($2::uuid[])",
      [actor.organizationId, ids, actor.id],
    ),
    countTasks(actor.organizationId, ids),
  ]);
  // Active before archived; the person's own order first, then by name.
  const order = (row: ProjectRow) => row.sort_key ?? Number.MAX_SAFE_INTEGER;
  return rows.rows
    .sort(
      (a, b) =>
        Number(a.archived) - Number(b.archived) ||
        order(a) - order(b) ||
        a.name.localeCompare(b.name, "ru") ||
        a.id.localeCompare(b.id),
    )
    .flatMap((row) => {
      const access = readable.get(row.id);
      return access ? [project(row, access, counts.get(row.id) ?? 0)] : [];
    });
}
// Rearranging the shelf is a personal, reversible preference: it never changes access, and a project
// the person cannot read cannot be placed on it.
export async function orderShelf(actor: Actor, input: ShelfOrder) {
  const ids = input.payload.projectIds;
  const readable = await readableProjects(actor);
  if (ids.some((id) => !readable.has(id))) throw new DomainError("not_found", 404, "Объект не найден");
  await transaction((c) =>
    idempotent(c, actor, "shelf.order", input.commandId, input, z.literal(true), async () => {
      await c.query("DELETE FROM shelf_entries WHERE user_id=$1", [actor.id]);
      await c.query(
        "INSERT INTO shelf_entries(user_id,project_id,sort_key) SELECT $1,id,ord-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS t(id,ord)",
        [actor.id, ids],
      );
      return true as const;
    }),
  );
  return listProjects(actor);
}
// The creator becomes the project's manager in the same transaction (roles-decision.md).
export async function createProject(actor: Actor, input: CreateProject) {
  return transaction((c) => createProjectWithin(c, actor, input));
}
// Public factory for a caller-owned atomic project/template transaction.
export async function createProjectWithin(c: PoolClient, actor: Actor, input: CreateProject) {
  assertCanCreateProject(actor);
  // The account type as it is now, also for a replay.
  assertCanCreateProject(await lockActor(c, actor));
  return idempotent(c, actor, "project.create", input.commandId, input, ProjectSchema, async () => {
    const id = randomUUID();
    await c.query("INSERT INTO projects(id,organization_id,name,created_by) VALUES($1,$2,$3,$4)", [
      id,
      actor.organizationId,
      input.payload.name,
      actor.id,
    ]);
    await addCreatorAsManager(c, id, actor);
    await initializeProjectDefaults(c, actor.organizationId, id, actor.id, input.payload.initialLanguage);
    await journal(c, {
      organizationId: actor.organizationId,
      actor,
      action: "project.created",
      objectType: "project",
      objectId: id,
      correlationId: input.commandId,
    });
    await emit(
      c,
      actor,
      {
        eventType: "project.created",
        aggregateId: id,
        aggregateVersion: 1,
        scopeId: id,
        payload: { projectId: id },
      },
      input.commandId,
    );
    return project(
      { id, name: input.payload.name, version: 1, archived: false },
      { role: "manager", capabilities: capabilities("manager") },
      0,
    );
  });
}
// Rename, archive and restore: managers only (administer). Archiving is reversible.
// The manager's current rights are checked before the idempotency record, also for a replay.
export async function updateProject(actor: Actor, id: string, input: UpdateProject) {
  return transaction(async (c) => {
    const r = await c.query<ProjectRow>(
      "SELECT id,name,version,archived_at IS NOT NULL AS archived FROM projects WHERE id=$1 AND organization_id=$2 FOR UPDATE",
      [id, actor.organizationId],
    );
    const row = r.rows[0];
    if (!row) throw new DomainError("not_found", 404, "Объект не найден");
    const access = await requireProject(actor, id, "administer", c);
    return idempotent(
      c,
      actor,
      "project.update",
      input.commandId,
      { id, ...input },
      ProjectSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        assertProjectChange(row.archived, input.payload);
        const archived = input.payload.archived ?? row.archived;
        const u = await c.query<ProjectRow>(
          "UPDATE projects SET name=$2,archived_at=CASE WHEN $3::boolean THEN coalesce(archived_at,now()) END,version=version+1 WHERE id=$1 RETURNING id,name,version,archived_at IS NOT NULL AS archived",
          [id, input.payload.name ?? row.name, archived],
        );
        const updated = u.rows[0]!;
        const entry = {
          organizationId: actor.organizationId,
          actor,
          objectType: "project" as const,
          objectId: id,
          correlationId: input.commandId,
        };
        if (updated.name !== row.name) await journal(c, { ...entry, action: "project.renamed" });
        if (updated.archived !== row.archived)
          await journal(c, { ...entry, action: updated.archived ? "project.archived" : "project.restored" });
        await emit(
          c,
          actor,
          {
            eventType: "project.updated",
            aggregateId: id,
            aggregateVersion: updated.version,
            scopeId: id,
            payload: { projectId: id },
          },
          input.commandId,
        );
        const counts = await countTasks(actor.organizationId, [id]);
        return project(
          updated,
          { role: access.role, capabilities: capabilities(access.role, [], [], updated.archived) },
          counts.get(id) ?? 0,
        );
      },
    );
  });
}
