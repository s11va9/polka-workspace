import { numberTotals } from "./sticker-summaries.js";
import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { BoardSnapshotSchema, BoardPageSchema, MoveResultSchema, type MovePlacement } from "@polka/contracts";
import { requireProject } from "../../identity/index.js";
import { idempotent, assertVersion } from "../../../commands.js";
import { views, card, record } from "./tasks.use-case.js";
import { lockProjectTree, assertOpenAllowed, assertCompletion } from "./subtasks.use-case.js";
import { assertTaskWritable } from "../domain/task.js";
import * as tasks from "../infrastructure/task.repository.js";
import * as repo from "../infrastructure/boards.repository.js";
const missing = () => new DomainError("not_found", 404, "Объект не найден");
const reject = (s: string) => new DomainError("structure_conflict", 409, s);
export async function readBoard(actor: Actor, id: string, focus?: string) {
  return transaction(async (c) => {
    const p = await c.query<{ project_id: string }>(
      "SELECT project_id FROM project_boards WHERE id=$1 AND organization_id=$2",
      [id, actor.organizationId],
    );
    if (!p.rows[0]) throw missing();
    await requireProject(actor, p.rows[0].project_id, "read", c);
    await c.query("SELECT id FROM project_boards WHERE id=$1 FOR SHARE", [id]);
    const stable = await repo.board(c, id, p.rows[0].project_id);
    if (!stable) throw missing();
    const cols = (await repo.columns(c, id)).filter((column) => !column.archived),
      stats = await repo.stats(c, id);
    const rows = await tasks.listByColumns(
      c,
      actor.organizationId,
      id,
      cols.map((column) => column.id),
      51,
    );
    let focusedColumn = -1;
    if (focus && !rows.some((column) => column.slice(0, 50).some((row) => row.id === focus))) {
      const cursor = await tasks.focusCursor(c, actor.organizationId, id, focus);
      if (cursor) {
        focusedColumn = cols.findIndex((column) => column.id === cursor.column_id);
        if (focusedColumn >= 0) {
          const [window = []] = await tasks.listByColumns(
            c,
            actor.organizationId,
            id,
            [cursor.column_id],
            51,
            cursor.id,
            cursor.board_rank,
          );
          rows[focusedColumn] = window;
        }
      }
    }
    const items = await views(
      c,
      actor,
      stable.projectId,
      rows.flatMap((x) => x.slice(0, 50)),
    );
    const byId = new Map(items.map((x) => [x.id, x]));
    const totals = await numberTotals(
      c,
      "t.organization_id=$1 AND t.board_id=$2 AND t.archived_at IS NULL AND t.deleted_at IS NULL",
      [actor.organizationId, id],
    );
    return BoardSnapshotSchema.parse({
      board: { ...stable, taskCount: stats.reduce((n, x) => n + x.total, 0) },
      columns: cols.map((x, i) => {
        const st = stats.find((s) => s.column_id === x.id);
        return {
          ...x,
          numberTotals: totals.filter((t) => t.columnId === x.id),
          stats: {
            total: st?.total ?? 0,
            checklistDone: st?.checklist_done ?? 0,
            checklistTotal: st?.checklist_total ?? 0,
          },
          tasks: rows[i]!.slice(0, 50).map((t) => byId.get(t.id)),
          nextCursor: rows[i]!.length > 50 ? rows[i]![49]!.id : null,
          ...(i === focusedColumn && rows[i]?.length ? { previousCursor: rows[i]![0]!.id } : {}),
        };
      }),
    });
  });
}
export async function readColumn(
  actor: Actor,
  id: string,
  column: string,
  cursor: string | undefined,
  version: number,
  before?: string,
) {
  return transaction(async (c) => {
    const p = await c.query<{ project_id: string }>(
      "SELECT project_id FROM project_boards WHERE id=$1 AND organization_id=$2",
      [id, actor.organizationId],
    );
    if (!p.rows[0]) throw missing();
    await requireProject(actor, p.rows[0].project_id, "read", c);
    await c.query("SELECT id FROM project_boards WHERE id=$1 FOR SHARE", [id]);
    const b = await repo.board(c, id, p.rows[0].project_id);
    assertVersion(b!.version, version);
    if (!(await repo.columns(c, id)).some((x) => x.id === column && !x.archived)) throw missing();
    let rank: string | undefined;
    if (cursor && before) throw reject("Выберите одно направление прокрутки");
    const anchor = before ?? cursor;
    if (anchor) {
      const row = await tasks.findById(c, actor.organizationId, anchor);
      if (!row || row.board_id !== id || row.column_id !== column || row.archived)
        throw reject("Список изменился, обновите доску");
      rank = row.board_rank;
    }
    const [rows = []] = await tasks.listByColumns(
      c,
      actor.organizationId,
      id,
      [column],
      51,
      anchor,
      rank,
      !!before,
    );
    const visible = before ? rows.slice(-50) : rows.slice(0, 50);
    return BoardPageSchema.parse({
      tasks: await views(c, actor, b!.projectId, visible),
      nextCursor: !before && rows.length > 50 ? visible[49]!.id : null,
      ...(before && rows.length > 50 ? { previousCursor: visible[0]!.id } : {}),
    });
  });
}
export async function movePlacement(actor: Actor, id: string, input: MovePlacement) {
  return transaction(async (c) => {
    const locator = await tasks.findById(c, actor.organizationId, id);
    if (!locator) throw missing();
    await lockProjectTree(c, locator.project_id);
    const destination = await c.query<{
      board_id: string;
      state: "todo" | "doing" | "done";
      archived: boolean;
      name: string;
    }>(
      "SELECT board_id,state,name,archived_at IS NOT NULL AS archived FROM board_columns WHERE id=$1 AND project_id=$2",
      [input.payload.columnId, locator.project_id],
    );
    if (!destination.rows[0]) throw missing();
    const dst = destination.rows[0];
    await c.query("SELECT id FROM project_boards WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE", [
      [locator.board_id, dst.board_id],
    ]);
    const row = await tasks.findById(c, actor.organizationId, id, true);
    if (!row) throw missing();
    const source = (
      await c.query<{ state: string; name: string }>(
        "SELECT state,name FROM board_columns WHERE id=$1 AND project_id=$2",
        [input.payload.sourceColumnId, row.project_id],
      )
    ).rows[0];
    if (!source) throw missing();
    await requireProject(
      actor,
      row.project_id,
      source.state !== dst.state || row.status !== dst.state
        ? ["edit_fields", "change_status"]
        : "edit_fields",
      c,
    );
    assertTaskWritable(row);
    const from = await repo.board(c, row.board_id, row.project_id),
      to = await repo.board(c, dst.board_id, row.project_id);
    if (!to || to.archived || dst.archived) throw reject("Доска или колонка в архиве");
    return idempotent(
      c,
      actor,
      "task.place",
      input.commandId,
      { id, ...input },
      MoveResultSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        if (row.column_id !== input.payload.sourceColumnId)
          throw reject("Исходная колонка изменилась, обновите доску");
        assertVersion(from!.version, input.sourceBoardVersion);
        assertVersion(to.version, input.destinationBoardVersion);
        const target = input.payload.beforeId;
        if (target === id) throw reject("Нельзя поставить задачу перед собой");
        if (dst.state !== "done") await assertOpenAllowed(c, row.parent_id);
        await assertCompletion(c, id, dst.state, row.completion_policy);
        const before = await card(c, actor, row);
        async function anchors() {
          let next: string | null = null;
          if (target) {
            const n = await c.query<{ board_rank: string }>(
              "SELECT board_rank FROM tasks WHERE id=$1 AND column_id=$2 AND archived_at IS NULL AND deleted_at IS NULL",
              [target, input.payload.columnId],
            );
            if (!n.rows[0]) throw reject("Целевая позиция изменилась");
            next = n.rows[0].board_rank;
          }
          const prev = await c.query<{ board_rank: string }>(
            "SELECT board_rank FROM tasks WHERE column_id=$1 AND id<>$2 AND archived_at IS NULL AND deleted_at IS NULL AND ($3::numeric IS NULL OR (board_rank,id)<($3::numeric,$4::uuid)) ORDER BY board_rank DESC,id DESC LIMIT 1",
            [input.payload.columnId, id, next, target],
          );
          return { next, prev: prev.rows[0]?.board_rank ?? "0" };
        }
        let a = await anchors();
        let rank = (
          await c.query<{ rank: string }>(
            "SELECT CASE WHEN $2::numeric IS NULL THEN $1::numeric+1024 ELSE ($1::numeric+$2::numeric)/2 END::numeric(30,12)::text AS rank",
            [a.prev, a.next],
          )
        ).rows[0]!.rank;
        if (
          a.next !== null &&
          (
            await c.query<{ exhausted: boolean }>(
              "SELECT $1::numeric<=$2::numeric OR $1::numeric>=$3::numeric AS exhausted",
              [rank, a.prev, a.next],
            )
          ).rows[0]!.exhausted
        ) {
          await c.query(
            "WITH ranks AS (SELECT id,row_number() OVER(ORDER BY board_rank,id)*1024 AS n FROM tasks WHERE column_id=$1) UPDATE tasks t SET board_rank=r.n FROM ranks r WHERE t.id=r.id",
            [input.payload.columnId],
          );
          a = await anchors();
          rank = (
            await c.query<{ rank: string }>(
              "SELECT (($1::numeric+$2::numeric)/2)::numeric(30,12)::text AS rank",
              [a.prev, a.next],
            )
          ).rows[0]!.rank;
        }
        await c.query(
          "UPDATE tasks SET board_id=$2,column_id=$3,board_rank=$4,status=$5,version=version+1,updated_at=now() WHERE id=$1",
          [id, dst.board_id, input.payload.columnId, rank, dst.state],
        );
        const after = await card(c, actor, (await tasks.findById(c, actor.organizationId, id))!);
        const beforeAudit = {
          ...before,
          boardName: from!.name,
          columnName: source.name,
          placementOrder: "Прежняя позиция",
        };
        const afterAudit = {
          ...after,
          boardName: to.name,
          columnName: dst.name,
          placementOrder: target ? "Перед выбранной задачей" : "В конец колонки",
        };
        await record(c, actor, input.commandId, "task.updated", beforeAudit, afterAudit);
        return {
          taskId: id,
          version: after.version,
          boardId: dst.board_id,
          columnId: input.payload.columnId,
          sourceBoardVersion: (await repo.board(c, row.board_id, row.project_id))!.version,
          destinationBoardVersion: (await repo.board(c, dst.board_id, row.project_id))!.version,
        };
      },
    );
  });
}
