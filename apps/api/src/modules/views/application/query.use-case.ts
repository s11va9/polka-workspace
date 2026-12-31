import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { SavedViewSchema, SaveViewResultSchema, type SaveView } from "@polka/contracts";
import { requireProject, requireActiveProject, journal } from "../../identity/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
export { queryTasks, bulkTasks } from "../../tasks/index.js";
type Row = {
  id: string;
  project_id: string;
  owner_id: string;
  name: string;
  visibility: "shared" | "personal";
  board_id: string | null;
  spec: unknown;
  layout: unknown;
  version: number;
  deleted_at: Date | null;
};
const view = (r: Row) =>
  SavedViewSchema.parse({
    id: r.id,
    projectId: r.project_id,
    ownerId: r.owner_id,
    name: r.name,
    visibility: r.visibility,
    boardId: r.board_id,
    spec: r.spec,
    layout: r.layout,
    version: r.version,
  });
async function find(c: PoolClient, actor: Actor, projectId: string, id: string) {
  return (
    await c.query<Row>(
      "SELECT * FROM saved_views WHERE id=$1 AND project_id=$2 AND organization_id=$3 FOR UPDATE",
      [id, projectId, actor.organizationId],
    )
  ).rows[0];
}
export async function listViews(actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "read");
  return (
    await pool.query<Row>(
      "SELECT * FROM saved_views WHERE project_id=$1 AND organization_id=$2 AND deleted_at IS NULL AND (visibility='shared' OR owner_id=$3) ORDER BY visibility,name,id",
      [projectId, actor.organizationId, actor.id],
    )
  ).rows.map(view);
}
export async function saveView(actor: Actor, projectId: string, input: SaveView) {
  return transaction(async (c) => {
    // Match task/project lock order before memberships and saved configuration.
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:task-tree:" + projectId]);
    await requireActiveProject(actor, projectId, "read", c);
    const current = input.id ? await find(c, actor, projectId, input.id) : undefined;
    if (input.id && (!current || (current.visibility === "personal" && current.owner_id !== actor.id)))
      throw new DomainError("not_found", 404, "Представление не найдено");
    const shared =
      current?.visibility === "shared" ||
      (input.payload.action === "save" && input.payload.visibility === "shared");
    if (shared) await requireProject(actor, projectId, "manage_structure", c);
    return idempotent(
      c,
      actor,
      "view.save",
      input.commandId,
      { projectId, ...input },
      SaveViewResultSchema,
      async () => {
        if (current) {
          if (current.deleted_at) throw new DomainError("not_found", 404, "Представление удалено");
          assertVersion(current.version, input.expectedVersion!);
        }
        const id = current?.id ?? randomUUID(),
          p = input.payload;
        if (p.action === "delete")
          await c.query(
            "UPDATE saved_views SET deleted_at=now(),version=version+1,updated_at=now() WHERE id=$1",
            [id],
          );
        else {
          if (
            p.boardId &&
            !(
              await c.query(
                "SELECT id FROM project_boards WHERE id=$1 AND project_id=$2 AND archived_at IS NULL",
                [p.boardId, projectId],
              )
            ).rowCount
          )
            throw new DomainError("not_found", 404, "Доска не найдена");
          if (new Set(p.layout.columns.map((col) => col.key)).size !== p.layout.columns.length)
            throw new DomainError("invalid_layout", 400, "Колонка указана дважды");
          if (!current) {
            const n = await c.query<{ n: number }>(
              "SELECT count(*)::int AS n FROM saved_views WHERE project_id=$1 AND deleted_at IS NULL AND (visibility='shared' OR owner_id=$2)",
              [projectId, actor.id],
            );
            if (n.rows[0]!.n >= 100) throw new DomainError("limit", 400, "Достигнут лимит 100 представлений");
          }
          await c.query(
            `INSERT INTO saved_views(id,organization_id,project_id,owner_id,name,visibility,board_id,spec,layout) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,visibility=EXCLUDED.visibility,board_id=EXCLUDED.board_id,spec=EXCLUDED.spec,layout=EXCLUDED.layout,version=saved_views.version+1,updated_at=now()`,
            [
              id,
              actor.organizationId,
              projectId,
              current?.owner_id ?? actor.id,
              p.name,
              p.visibility,
              p.boardId,
              JSON.stringify(p.spec),
              JSON.stringify(p.layout),
            ],
          );
        }
        const after = (await find(c, actor, projectId, id))!;
        await c.query(
          "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            randomUUID(),
            actor.organizationId,
            projectId,
            actor.id,
            "view." + p.action,
            id,
            current ? JSON.stringify(view(current)) : null,
            JSON.stringify(p.action === "delete" ? null : view(after)),
          ],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "view." + p.action,
          objectType: "project",
          objectId: projectId,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: "project.views_changed",
            aggregateId: id,
            aggregateVersion: after.version,
            scopeId: projectId,
            payload: { projectId },
          },
          input.commandId,
        );
        return { id, version: after.version, view: p.action === "delete" ? null : view(after) };
      },
    );
  });
}
