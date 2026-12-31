import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  TaskQueryPageSchema,
  TaskCardSchema,
  SaveViewResultSchema,
  BulkTasksResultSchema,
  type QuerySpec,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
const spec: QuerySpec = { all: [], any: [], sort: { field: "dueDate", direction: "asc" } };
async function fixture(run: (p: string, jwt: string) => Promise<void>) {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member", { denied: ["manage_structure"] }],
    ],
    undefined,
    db,
  );
  try {
    await run(p.projectId, await token());
  } finally {
    await dropScratchProject(p.projectId, db);
  }
}
async function create(p: string, jwt: string, title: string) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId: p, title }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
async function query(p: string, jwt: string, input: object = {}) {
  return request(`/api/v1/projects/${p}/task-query`, jwt, "POST", { spec, ...input });
}
test("inclusive deadline includes its boundary and preserves strict before for overdue queries", () =>
  fixture(async (p, jwt) => {
    for (const date of ["2026-12-01", "2026-12-02", "2026-12-03", null]) {
      await db.query(
        "INSERT INTO tasks(id,organization_id,project_id,title,created_by,due_date) VALUES($1,$2,$3,$4,$5,$6)",
        [randomUUID(), FIXTURES.organization, p, "Срок " + date, FIXTURES.alice, date],
      );
    }
    const dates = async (op: "before" | "onOrBefore") => {
      const result = await query(p, jwt, {
        spec: { ...spec, all: [{ kind: "date", field: "dueDate", op, value: "2026-12-02" }] },
      });
      return TaskQueryPageSchema.parse(await result.json()).tasks.map((task) => task.dueDate);
    };
    expect(await dates("onOrBefore")).toEqual(["2026-12-01", "2026-12-02"]);
    expect(await dates("before")).toEqual(["2026-12-01"]);
  }));
test("server AST covers all tasks; keyset pages have no duplicate/null loss, stale/rebound cursors and ACL are checked", () =>
  fixture(async (p, jwt) => {
    for (let i = 0; i < 68; i++)
      await db.query(
        "INSERT INTO tasks(id,organization_id,project_id,title,created_by,due_date) VALUES($1,$2,$3,$4,$5,$6)",
        [
          randomUUID(),
          FIXTURES.organization,
          p,
          "Строка " + String(i).padStart(3, "0"),
          FIXTURES.alice,
          i < 60 ? "2026-10-20" : null,
        ],
      );
    const first = TaskQueryPageSchema.parse(await (await query(p, jwt)).json());
    expect(first.total).toBe(68);
    expect(first.tasks).toHaveLength(50);
    expect(first.nextCursor).toBeTruthy();
    const second = TaskQueryPageSchema.parse(
      await (await query(p, jwt, { cursor: first.nextCursor })).json(),
    );
    expect(second.tasks).toHaveLength(18);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.tasks, ...second.tasks].map((t) => t.id)).size).toBe(68);
    expect(second.tasks.slice(-8).every((t) => t.dueDate === null)).toBe(true);
    const needle = await create(p, jwt, "100% _SQL' OR TRUE --");
    const filtered = { ...spec, all: [{ kind: "text", field: "title", op: "contains", value: "100% _SQL" }] };
    const f = TaskQueryPageSchema.parse(await (await query(p, jwt, { spec: filtered })).json());
    expect(f.tasks.map((t) => t.id)).toEqual([needle.id]);
    expect(f.total).toBe(1);
    const byColumn = TaskQueryPageSchema.parse(
      await (
        await query(p, jwt, { boardId: needle.boardId, columnId: needle.columnId, spec: filtered })
      ).json(),
    );
    expect(byColumn.tasks.map((t) => t.id)).toEqual([needle.id]);
    await db.query(
      "INSERT INTO task_checklist_items(id,task_id,text,done,position) VALUES($1,$2,$3,true,0),($4,$2,$5,false,1)",
      [randomUUID(), needle.id, "Сделано", randomUUID(), "Открыто"],
    );
    const progress = TaskQueryPageSchema.parse(
      await (
        await query(p, jwt, { boardId: needle.boardId, columnId: needle.columnId, spec: filtered })
      ).json(),
    );
    expect([progress.total, progress.checklistDone, progress.checklistTotal]).toEqual([1, 1, 2]);

    expect((await query(p, jwt, { columnId: randomUUID() })).status).toBe(404);

    expect((await query(p, jwt, { cursor: first.nextCursor })).status).toBe(409);
    expect(
      (await query(p, jwt, { spec: filtered, cursor: second.tasks.length ? first.nextCursor : undefined }))
        .status,
    ).toBe(409);
    expect((await query(p, await token("eve"))).status).toBe(404);
    expect(
      (
        await query(p, jwt, {
          spec: {
            ...spec,
            all: [{ kind: "choice", field: "columnId", op: "in", values: ["x'); DROP TABLE tasks; --"] }],
          },
        })
      ).status,
    ).toBe(400);
    const field = await request(
      `/api/v1/projects/${p}/fields`,
      jwt,
      "POST",
      command({ name: "Сложность фильтра", type: "number", showOnCard: false }),
    );
    expect(field.status).toBe(201);
    const definition = await field.json();
    await request(
      `/api/v1/tasks/${needle.id}`,
      jwt,
      "PATCH",
      command({ fields: { [definition.id]: 13 } }, needle.version),
    );
    const custom = TaskQueryPageSchema.parse(
      await (
        await query(p, jwt, {
          spec: { ...spec, all: [{ kind: "custom", fieldId: definition.id, op: "eq", value: 13 }] },
        })
      ).json(),
    );
    expect(custom.total).toBe(1);
    expect(custom.tasks[0]!.fields).toContainEqual({ fieldId: definition.id, value: 13 });
  }));
test("personal/shared saved views store configuration, version conflicts and current ACL precede replay", () =>
  fixture(async (p, jwt) => {
    const boards = await (await request(`/api/v1/projects/${p}/boards`, jwt)).json();
    const layout = { mode: "table", columns: [{ key: "title", width: 320, hidden: false }] };
    const save = (body: object, who = jwt) =>
      request(`/api/v1/projects/${p}/view-commands`, who, "POST", body);
    const cmd = command({
      action: "save",
      name: "Моя выборка",
      visibility: "personal",
      boardId: boards[0].id,
      spec,
      layout,
    });
    const created = SaveViewResultSchema.parse(await (await save(cmd)).json());
    const bob = await token("bob");
    expect(await (await request(`/api/v1/projects/${p}/views`, bob)).json()).toEqual([]);
    const share = command({
      action: "save",
      name: "Общие сроки",
      visibility: "shared",
      boardId: boards[0].id,
      spec,
      layout,
    });
    const shared = SaveViewResultSchema.parse(await (await save(share)).json());
    expect(
      (await (await request(`/api/v1/projects/${p}/views`, bob)).json()).map((v: { id: string }) => v.id),
    ).toEqual([shared.id]);
    const denied = { ...share, id: shared.id, expectedVersion: shared.version, commandId: randomUUID() };
    expect((await save(denied, bob)).status).toBe(403);
    const changed = {
      ...cmd,
      id: created.id,
      expectedVersion: created.version,
      commandId: randomUUID(),
      payload: { ...cmd.payload, name: "Обновлено" },
    };
    const update = await save(changed);
    expect(update.status).toBe(200);
    expect((await save({ ...changed, commandId: randomUUID() })).status).toBe(409);
    expect((await save(changed)).status).toBe(200);
    await db.query(
      "UPDATE project_members SET role='member',denied=ARRAY['manage_structure']::text[] WHERE project_id=$1 AND user_id=$2",
      [p, FIXTURES.alice],
    );
    expect((await save(share)).status).toBe(403);
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [p, FIXTURES.alice]);
    expect((await save(cmd)).status).toBe(404);
  }));
test("bulk returns per-row success/conflict/not_found, is replay-safe and uses task completion/permission rules", () =>
  fixture(async (p, jwt) => {
    const good = await create(p, jwt, "Изменить"),
      stale = await create(p, jwt, "Конфликт"),
      parent = await create(p, jwt, "Родитель");
    await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: p, title: "Открытая подзадача", parentId: parent.id }),
    );
    const currentParent = TaskCardSchema.parse(
      await (await request(`/api/v1/tasks/${parent.id}`, jwt)).json(),
    );
    const cmd = {
      rows: [
        { taskId: good.id, commandId: randomUUID(), expectedVersion: good.version },
        { taskId: stale.id, commandId: randomUUID(), expectedVersion: 99 },
        { taskId: randomUUID(), commandId: randomUUID(), expectedVersion: 1 },
        { taskId: parent.id, commandId: randomUUID(), expectedVersion: currentParent.version },
      ],
      payload: { status: "done" },
    };
    const run = () => request(`/api/v1/projects/${p}/task-bulk`, jwt, "POST", cmd);
    const result = BulkTasksResultSchema.parse(await (await run()).json());
    expect(result.results.map((r) => r.ok)).toEqual([true, false, false, false]);
    expect(result.results[1]!.code).toBe("conflict");
    expect(result.results[2]!.code).toBe("not_found");
    const replay = BulkTasksResultSchema.parse(await (await run()).json());
    expect(replay.results[0]!.version).toBe(result.results[0]!.version);
    const before = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${good.id}`, jwt)).json());
    expect(before.status).toBe("done");
    await db.query(
      "UPDATE project_members SET role='member',denied=ARRAY['change_status']::text[] WHERE project_id=$1 AND user_id=$2",
      [p, FIXTURES.alice],
    );
    const denied = BulkTasksResultSchema.parse(await (await run()).json());
    expect(denied.results[0]!.code).toBe("forbidden");
  }));

test("a task created on another board keeps the selected board cursor usable", () =>
  fixture(async (projectId, jwt) => {
    const firstTask = await create(projectId, jwt, "Первая");
    await create(projectId, jwt, "Вторая");
    const other = await request(
      "/api/v1/projects/" + projectId + "/board-commands",
      jwt,
      "POST",
      command({ action: "createBoard", name: "Соседняя" }),
    );
    expect(other.ok).toBe(true);
    const { boardId } = (await other.json()) as { boardId: string };
    const scope = { boardId: firstTask.boardId, limit: 1 };
    const grouped = TaskQueryPageSchema.parse(
      await (await query(projectId, jwt, { ...scope, groupByColumn: true })).json(),
    );
    const column = grouped.columnStats?.find((item) => item.columnId === firstTask.columnId);
    expect(column?.total).toBe(2);
    expect(column?.nextCursor).toBeTruthy();
    const continuation = TaskQueryPageSchema.parse(
      await (
        await query(projectId, jwt, { ...scope, columnId: firstTask.columnId, cursor: column?.nextCursor })
      ).json(),
    );
    expect(continuation.tasks).toHaveLength(1);
    expect(continuation.tasks[0]?.id).not.toBe(grouped.tasks[0]?.id);
    const first = TaskQueryPageSchema.parse(await (await query(projectId, jwt, scope)).json());
    expect(first.nextCursor).toBeTruthy();
    const createOnOther = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId, boardId, title: "Другая" }),
    );
    expect(createOnOther.ok).toBe(true);
    const next = await query(projectId, jwt, { ...scope, cursor: first.nextCursor });
    expect(next.status).toBe(200);
    const second = TaskQueryPageSchema.parse(await next.json());
    expect(second.tasks).toHaveLength(1);
    expect(second.tasks[0]?.id).not.toBe(first.tasks[0]?.id);
  }));

test("owner backlog finds task numbers and missing assignments or deadlines, sorts actual numeric values and reads estimates", () =>
  fixture(async (p, jwt) => {
    const response = await request(
      `/api/v1/projects/${p}/fields`,
      jwt,
      "POST",
      command({ name: "Влияние", type: "number", showOnCard: false }),
    );
    expect(response.status).toBe(201);
    const fieldId = (await response.json()).id as string;
    const ids: string[] = [];
    for (const [index, points] of [0, 2, 10, null].entries()) {
      const item = TaskCardSchema.parse(
        await (
          await request(
            "/api/v1/tasks",
            jwt,
            "POST",
            command({
              projectId: p,
              title: "Проверка " + index,
              ...(index < 2 ? { assigneeIds: [FIXTURES.alice] } : {}),
              ...(index === 0 || index === 2 ? { dueDate: "2027-02-01" } : {}),
            }),
          )
        ).json(),
      );
      ids.push(item.id);
      if (points !== null)
        expect(
          (
            await request(
              `/api/v1/tasks/${item.id}`,
              jwt,
              "PATCH",
              command({ fields: { [fieldId]: points } }, item.version),
            )
          ).status,
        ).toBe(200);
      if (index === 0) {
        expect(
          (
            await request(
              `/api/v1/tasks/${item.id}/estimate`,
              jwt,
              "PATCH",
              command({ estimateSeconds: 0 }, 0),
            )
          ).status,
        ).toBe(200);
        const q = TaskQueryPageSchema.parse(
          await (
            await query(p, jwt, {
              spec: {
                ...spec,
                all: [
                  {
                    kind: "text",
                    field: "titleOrKey",
                    op: "contains",
                    value: item.key.toLowerCase().replace("-", "‑"),
                  },
                ],
              },
            })
          ).json(),
        );
        expect(q.tasks.map((row) => row.id)).toEqual([item.id]);
      }
    }
    const both = {
      ...spec,
      all: [
        { kind: "date", field: "dueDate", op: "empty", value: null },
        { kind: "choice", field: "assigneeId", op: "empty", values: [] },
      ],
    };
    expect(
      TaskQueryPageSchema.parse(await (await query(p, jwt, { spec: both })).json()).tasks.map(
        (row) => row.id,
      ),
    ).toEqual([ids[3]]);
    for (const direction of ["asc", "desc"]) {
      const options = {
        spec: { ...spec, sort: { field: "customNumber", fieldId, direction } },
        limit: 2,
        includeEstimates: true,
      };
      const a = TaskQueryPageSchema.parse(await (await query(p, jwt, options)).json());
      const b = TaskQueryPageSchema.parse(
        await (await query(p, jwt, { ...options, cursor: a.nextCursor })).json(),
      );
      const rows = [...a.tasks, ...b.tasks];
      expect(rows.map((row) => row.id)).toEqual(direction === "asc" ? ids : [ids[2], ids[1], ids[0], ids[3]]);
      expect(rows.find((row) => row.id === ids[0])?.estimateSeconds).toBe(0);
      expect(rows.find((row) => row.id === ids[3])?.estimateSeconds).toBeNull();
      expect(b.nextCursor).toBeNull();
    }
    expect(
      (
        await query(p, jwt, {
          spec: { ...spec, sort: { field: "customNumber", fieldId: randomUUID(), direction: "asc" } },
        })
      ).status,
    ).toBe(400);
  }));
