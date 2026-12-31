import { randomUUID } from "node:crypto";
import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { BoardResultSchema, starterBoard, type BoardCommand } from "@polka/contracts";
import { requireProject, journal } from "../../identity/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import { lockProjectTree } from "./subtasks.use-case.js";
import * as repo from "../infrastructure/boards.repository.js";
const missing = () => new DomainError("not_found", 404, "Доска или колонка не найдена");
const reject = (s: string) => new DomainError("structure_conflict", 409, s);
export async function listBoards(actor: Actor, projectId: string) {
  return transaction(async (c) => {
    await requireProject(actor, projectId, "read", c);
    return repo.boards(c, projectId);
  });
}
export async function configureBoard(actor: Actor, projectId: string, input: BoardCommand) {
  return transaction(async (c) => {
    await lockProjectTree(c, projectId);
    await requireProject(actor, projectId, "manage_structure", c);
    const p = input.payload;
    const b = "boardId" in p ? await repo.board(c, p.boardId, projectId, true) : undefined;
    if ("boardId" in p && !b) throw missing();
    return idempotent(
      c,
      actor,
      "board.configure",
      input.commandId,
      { projectId, ...input },
      BoardResultSchema,
      async () => {
        if (b) assertVersion(b.version, input.expectedVersion!);
        const all = await repo.boards(c, projectId);
        const id = b?.id ?? randomUUID();
        if (p.action === "createBoard" || p.action === "renameBoard") {
          if (
            all.some(
              (x) =>
                x.id !== id &&
                x.name.trim().toLocaleLowerCase("ru") === p.name.trim().toLocaleLowerCase("ru"),
            )
          )
            throw reject("Доска с таким именем уже есть, включая архив");
        }
        if (p.action === "createBoard") {
          if (all.length >= 50) throw reject("Максимум 50 досок проекта");
          await c.query(
            "INSERT INTO project_boards(id,project_id,organization_id,name,position) VALUES($1,$2,$3,$4,$5)",
            [id, projectId, actor.organizationId, p.name, all.length],
          );
          for (const [pos, name] of starterBoard[p.initialLanguage ?? "ru"].columns.entries())
            await c.query(
              "INSERT INTO board_columns(id,project_id,board_id,name,state,tone,position) VALUES($1,$2,$3,$4,$5,$6,$7)",
              [
                randomUUID(),
                projectId,
                id,
                name,
                ["todo", "doing", "doing", "done"][pos],
                ["purple", "blue", "orange", "sage"][pos],
                pos,
              ],
            );
        } else if (p.action === "renameBoard") {
          await c.query("UPDATE project_boards SET name=$2 WHERE id=$1", [id, p.name]);
        } else if (p.action === "archiveBoard") {
          if (b!.archived) throw reject("Доска уже в архиве");
          if (all.filter((x) => !x.archived).length <= 1)
            throw reject("Последнюю активную доску нельзя архивировать");
          await c.query("UPDATE project_boards SET archived_at=now() WHERE id=$1", [id]);
        } else if (p.action === "restoreBoard") {
          if (!b!.archived) throw reject("Доска уже активна");
          await c.query("UPDATE project_boards SET archived_at=NULL WHERE id=$1", [id]);
        } else if (p.action === "reorderBoards") {
          if (p.ids.length !== all.length || p.ids.some((x) => !all.some((b) => b.id === x)))
            throw reject("Порядок должен включать каждую доску");
          await c.query(
            "UPDATE project_boards b SET position=u.n-1,version=version+1 FROM unnest($2::uuid[]) WITH ORDINALITY u(id,n) WHERE b.project_id=$1 AND b.id=u.id",
            [projectId, p.ids],
          );
        } else {
          if (b!.archived) throw reject("Сначала восстановите доску");
          const cols = await repo.columns(c, id);
          if (p.action === "createColumn" || p.action === "renameColumn")
            if (cols.some((x) => ("columnId" in p ? x.id !== p.columnId : true) && x.name === p.name))
              throw reject("Колонка с таким именем уже есть, включая архив");
          if (p.action === "createColumn") {
            if (cols.length >= 30) throw reject("Максимум 30 колонок доски");
            await c.query(
              "INSERT INTO board_columns(id,project_id,board_id,name,state,tone,position) VALUES($1,$2,$3,$4,$5,$6,$7)",
              [randomUUID(), projectId, id, p.name, p.state, p.tone, cols.length],
            );
          } else if (p.action === "reorderColumns") {
            if (p.ids.length !== cols.length || p.ids.some((x) => !cols.some((k) => k.id === x)))
              throw reject("Порядок должен включать каждую колонку");
            await c.query(
              "UPDATE board_columns k SET position=u.n-1,version=version+1 FROM unnest($2::uuid[]) WITH ORDINALITY u(id,n) WHERE k.board_id=$1 AND k.id=u.id",
              [id, p.ids],
            );
          } else {
            const col = cols.find((x) => x.id === p.columnId);
            if (!col) throw missing();
            if (p.action === "renameColumn")
              await c.query("UPDATE board_columns SET name=$2,tone=$3,version=version+1 WHERE id=$1", [
                col.id,
                p.name,
                p.tone,
              ]);
            else if (p.action === "archiveColumn") {
              if (col.archived) throw reject("Колонка уже в архиве");
              if (cols.filter((x) => !x.archived && x.state === col.state).length <= 1)
                throw reject("Нужна хотя бы одна активная колонка для каждого состояния");
              const n = await c.query("SELECT 1 FROM tasks WHERE column_id=$1 LIMIT 1", [col.id]);
              if (n.rows.length)
                throw reject("Сначала перенесите все задачи из колонки, включая архив и корзину");
              await c.query("UPDATE board_columns SET archived_at=now(),version=version+1 WHERE id=$1", [
                col.id,
              ]);
            } else {
              if (!col.archived) throw reject("Колонка уже активна");
              await c.query("UPDATE board_columns SET archived_at=NULL,version=version+1 WHERE id=$1", [
                col.id,
              ]);
            }
          }
        }
        if (p.action !== "createBoard" && p.action !== "reorderBoards")
          await c.query("UPDATE project_boards SET version=version+1 WHERE id=$1", [id]);
        const after = await repo.board(c, id, projectId);
        await c.query(
          "INSERT INTO audit_events(id,organization_id,scope_id,actor_id,action,aggregate_id,before_data,after_data) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [
            randomUUID(),
            actor.organizationId,
            projectId,
            actor.id,
            "board." + p.action,
            id,
            JSON.stringify(b ?? null),
            JSON.stringify(p),
          ],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "project.boards_changed",
          objectType: "project",
          objectId: projectId,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: "project.boards_changed",
            aggregateId: id,
            aggregateVersion: after!.version,
            scopeId: projectId,
            payload: { projectId },
          },
          input.commandId,
        );
        return { boardId: id, version: after!.version };
      },
    );
  });
}

export async function listBoardColumns(actor: Actor, id: string) {
  return transaction(async (c) => {
    const p = await c.query<{ project_id: string }>(
      "SELECT project_id FROM project_boards WHERE id=$1 AND organization_id=$2",
      [id, actor.organizationId],
    );
    if (!p.rows[0]) throw missing();
    await requireProject(actor, p.rows[0].project_id, "read", c);
    return repo.columns(c, id);
  });
}
