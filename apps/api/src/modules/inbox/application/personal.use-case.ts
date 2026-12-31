import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  PersonalItemSchema,
  PersonalStateResultSchema,
  type MyWorkRequest,
  type PersonalState,
  type QuerySpec,
} from "@polka/contracts";
import { lockActor, journal, readableProjects } from "../../identity/index.js";
import { queryMyTasks, taskReference, taskSearchSourceSQL } from "../../tasks/index.js";
import { projectReference, projectSearchSourceSQL } from "../../workspace/index.js";
import { pageReference, pageSearchSourceSQL } from "../../documents/index.js";
import { idempotent, emit } from "../../../commands.js";
type Row = {
  target_id: string;
  kind: "project" | "task" | "page";
  project_id: string | null;
  favorite: boolean;
  recent_at: Date | null;
  version: number;
};
const ref = (c: Parameters<typeof taskReference>[0], actor: Actor, kind: Row["kind"], id: string) =>
  kind === "task"
    ? taskReference(c, actor, id)
    : kind === "page"
      ? pageReference(actor, id, c)
      : projectReference(actor, id, c);
export async function myWork(actor: Actor, input: MyWorkRequest, includeColumns = false) {
  const spec: QuerySpec = {
    all: input.includeDone ? [] : [{ kind: "choice", field: "status", op: "notIn", values: ["done"] }],
    any: [],
    sort: { field: "dueDate", direction: "asc" },
  };
  const assigned = {
      kind: "choice" as const,
      field: "assigneeId" as const,
      op: "in" as const,
      values: [actor.id],
    },
    created = { kind: "choice" as const, field: "createdBy" as const, op: "in" as const, values: [actor.id] },
    following = {
      kind: "choice" as const,
      field: "followerId" as const,
      op: "in" as const,
      values: [actor.id],
    };
  if (input.mode === "created") spec.all.push(created);
  else if (input.mode === "following") spec.all.push(following);
  else if (input.mode === "all") spec.any = [assigned, created, following];
  else {
    spec.all.push(assigned);
    if (input.mode === "today" || input.mode === "overdue")
      spec.all.push({
        kind: "date",
        field: "dueDate",
        op: input.mode === "today" ? "on" : "before",
        value: input.today,
      });
  }
  return queryMyTasks(actor, { spec, ...(input.cursor ? { cursor: input.cursor } : {}) }, includeColumns);
}
export async function personalItems(actor: Actor) {
  return transaction(async (c) => {
    const current = await lockActor(c, actor);
    const projects = await readableProjects(current, c);
    const rows = await c.query<Row & { title: string; key: string | null }>(
      `WITH sources AS (
         ${taskSearchSourceSQL} UNION ALL ${projectSearchSourceSQL} UNION ALL ${pageSearchSourceSQL}
       )
       SELECT DISTINCT i.target_id,i.kind,i.favorite,i.recent_at,s.project_id,s.title,s.key
       FROM personal_items i JOIN sources s ON s.kind=i.kind AND s.id=i.target_id AND s.organization_id=i.organization_id
       WHERE i.user_id=$1 AND i.organization_id=$2 AND (i.favorite OR i.recent_at IS NOT NULL)
         AND (s.project_id=ANY($3::uuid[]) OR (s.project_id IS NULL AND s.owner_id=$1 AND $4::boolean))
       ORDER BY i.favorite DESC,i.recent_at DESC NULLS LAST,i.target_id LIMIT 300`,
      [current.id, current.organizationId, [...projects.keys()], current.accountType === "internal"],
    );
    return rows.rows.map((row) =>
      PersonalItemSchema.parse({
        id: row.target_id,
        projectId: row.project_id,
        kind: row.kind,
        title: row.title,
        ...(row.key ? { key: row.key } : {}),
        favorite: row.favorite,
        recentAt: row.recent_at?.toISOString() ?? null,
      }),
    );
  });
}
export async function setPersonal(actor: Actor, input: PersonalState) {
  return transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["polka:personal:" + actor.id]);
    await lockActor(c, actor);
    const p = input.payload;
    // Removing a personal bookmark is allowed even after losing source access; it returns no metadata.
    const own = (
      await c.query<Row>("SELECT * FROM personal_items WHERE user_id=$1 AND kind=$2 AND target_id=$3", [
        actor.id,
        p.kind,
        p.id,
      ])
    ).rows[0];
    if (p.action === "unfavorite" && !own)
      return idempotent(
        c,
        actor,
        "personal.set",
        input.commandId,
        input,
        PersonalStateResultSchema,
        async () => ({ id: p.id, ok: true as const }),
      );
    const target =
      p.action === "unfavorite" && own
        ? { id: p.id, projectId: own.project_id }
        : await ref(c, actor, p.kind, p.id);
    if (!target) throw new DomainError("not_found", 404, "Объект не найден");
    return idempotent(
      c,
      actor,
      "personal.set",
      input.commandId,
      input,
      PersonalStateResultSchema,
      async () => {
        if (p.action === "favorite" && !own?.favorite) {
          const count = await c.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM personal_items WHERE user_id=$1 AND favorite",
            [actor.id],
          );
          if (count.rows[0]!.n >= 200)
            throw new DomainError("limit", 400, "В избранном может быть до 200 объектов");
        }
        const row = await c.query<Row>(
          `INSERT INTO personal_items(user_id,organization_id,project_id,kind,target_id,favorite,recent_at) VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $7 THEN now() END) ON CONFLICT(user_id,kind,target_id) DO UPDATE SET favorite=CASE WHEN $7 THEN personal_items.favorite ELSE $6 END,recent_at=CASE WHEN $7 THEN now() ELSE personal_items.recent_at END,version=personal_items.version+1 RETURNING *`,
          [
            actor.id,
            actor.organizationId,
            target.projectId,
            p.kind,
            p.id,
            p.action === "favorite",
            p.action === "recent",
          ],
        );
        await c.query(
          "UPDATE personal_items SET recent_at=NULL WHERE user_id=$1 AND (kind,target_id) IN (SELECT kind,target_id FROM personal_items WHERE user_id=$1 AND recent_at IS NOT NULL ORDER BY recent_at DESC,target_id OFFSET 100)",
          [actor.id],
        );
        await c.query("DELETE FROM personal_items WHERE user_id=$1 AND NOT favorite AND recent_at IS NULL", [
          actor.id,
        ]);
        if (p.action !== "recent") {
          await journal(c, {
            organizationId: actor.organizationId,
            actor,
            action: "personal." + p.action,
            objectType: p.kind,
            objectId: p.id,
            correlationId: input.commandId,
          });
          await emit(
            c,
            actor,
            {
              eventType: "personal.changed",
              aggregateId: actor.id,
              aggregateVersion: row.rows[0]!.version,
              scopeId: actor.id,
              payload: { userId: actor.id },
            },
            input.commandId,
          );
        }
        return { id: p.id, ok: true as const };
      },
    );
  });
}
