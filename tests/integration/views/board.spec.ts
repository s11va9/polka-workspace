import { afterAll, test, expect } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  TaskCardSchema,
  BoardSchema,
  BoardSnapshotSchema,
  type Board,
  type BoardCommand,
  type TaskCard,
  type BoardSnapshot,
} from "@polka/contracts";
import { token, request, scratchProject, dropScratchProject, command, FIXTURES } from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
async function fixture(run: (p: string, jwt: string, b: Board) => Promise<void>) {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member", { denied: ["create", "edit_fields", "change_status", "manage_structure"] }],
    ],
    undefined,
    db,
  );
  try {
    const jwt = await token();
    const b = BoardSchema.parse(
      (await (await request(`/api/v1/projects/${p.projectId}/boards`, jwt)).json())[0],
    );
    await run(p.projectId, jwt, b);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
}
async function board(id: string, jwt: string) {
  const r = await request(`/api/v1/boards/${id}`, jwt);
  expect(r.status).toBe(200);
  return BoardSnapshotSchema.parse(await r.json());
}
test.each([6, 30])("the board reads 120 tasks in %i columns with independent rank order", async (count) => {
  await fixture(async (projectId, jwt, item) => {
    const perColumn = 120 / count;
    await db.query(
      `INSERT INTO board_columns(id,project_id,board_id,name,position,state,tone)
       SELECT gen_random_uuid(),$1,$2,'Этап '||n,n,'todo','purple'
       FROM generate_series((SELECT count(*)::int FROM board_columns WHERE board_id=$2),$3::int-1) n`,
      [projectId, item.id, count],
    );
    await db.query(
      `INSERT INTO tasks(id,organization_id,project_id,title,status,board_id,column_id,board_rank,created_by)
       SELECT gen_random_uuid(),$1,c.project_id,'Строка '||n,c.state,c.board_id,c.id,n*1024,$2
       FROM board_columns c CROSS JOIN generate_series($3::int,1,-1) n WHERE c.board_id=$4`,
      [FIXTURES.organization, FIXTURES.alice, perColumn, item.id],
    );
    const snapshot = await board(item.id, jwt);
    expect(snapshot.columns).toHaveLength(count);
    expect(snapshot.board.taskCount).toBe(120);
    for (const column of snapshot.columns) {
      expect(column.stats.total).toBe(perColumn);
      expect(column.tasks.map((t) => t.title)).toEqual(
        Array.from({ length: perColumn }, (_, i) => "Строка " + (i + 1)),
      );
    }
    if (process.env.POLKA_BOARD_TIMINGS === "1") {
      const samples: number[] = [];
      for (let i = 0; i < 30; i++) {
        const start = performance.now();
        await board(item.id, jwt);
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);
      console.log(
        JSON.stringify({
          columns: count,
          tasks: 120,
          samples: samples.length,
          medianMs: samples[14],
          p95Ms: samples[28],
        }),
      );
    }
  });
});
async function configure(
  p: string,
  jwt: string,
  payload: BoardCommand["payload"],
  version?: number,
  commandId = randomUUID(),
) {
  return request(`/api/v1/projects/${p}/board-commands`, jwt, "POST", {
    commandId,
    ...(version ? { expectedVersion: version } : {}),
    payload,
  });
}
async function create(p: string, jwt: string, title: string, column?: string) {
  const r = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: p, title, ...(column ? { columnId: column } : {}) }),
  );
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
async function move(
  t: TaskCard,
  jwt: string,
  to: BoardSnapshot,
  column: string,
  beforeId: string | null = null,
  source?: BoardSnapshot,
  commandId = randomUUID(),
) {
  const from = source ?? to;
  return request(`/api/v1/tasks/${t.id}/placement`, jwt, "POST", {
    commandId,
    expectedVersion: t.version,
    sourceBoardVersion: from.board.version,
    destinationBoardVersion: to.board.version,
    payload: { sourceColumnId: t.columnId, columnId: column, beforeId },
  });
}
async function get(t: TaskCard, jwt: string) {
  return TaskCardSchema.parse(await (await request(`/api/v1/tasks/${t.id}`, jwt)).json());
}
test("project defaults, legacy status mapping, explicit create column and cover ACL stay canonical", () =>
  fixture(async (p, jwt, b) => {
    const initial = await board(b.id, jwt);
    expect(initial.columns.map((c) => [c.name, c.state])).toEqual([
      ["Идеи", "todo"],
      ["В работе", "doing"],
      ["На проверке", "doing"],
      ["Готово", "done"],
    ]);
    let t = await create(p, jwt, "Основная");
    expect(t.boardId).toBe(b.id);
    expect(t.columnId).toBe(initial.columns[0]!.id);
    const other = await create(p, jwt, "Проверка", initial.columns[2]!.id);
    expect(other.status).toBe("doing");
    t = TaskCardSchema.parse(
      await (
        await request(
          `/api/v1/tasks/${t.id}`,
          jwt,
          "PATCH",
          command({ status: "done", cover: "sage" }, t.version),
        )
      ).json(),
    );
    expect(t.columnId).toBe(initial.columns[3]!.id);
    expect(t.cover).toBe("sage");
    const bob = await token("bob");
    expect(
      (await request(`/api/v1/tasks/${t.id}`, bob, "PATCH", command({ cover: "blue" }, t.version))).status,
    ).toBe(403);
    expect(
      (await request("/api/v1/tasks", bob, "POST", command({ projectId: p, title: "Нет" }))).status,
    ).toBe(403);
    expect((await board(b.id, jwt)).board.taskCount).toBe(2);
  }));
test("multiple boards: archive is reversible/read-only, names include archive and ACL precedes replay", () =>
  fixture(async (p, jwt, b) => {
    const out = await configure(p, jwt, { action: "createBoard", name: "Фронт" });
    expect(out.status).toBe(200);
    const id = (await out.json()).boardId;
    const frontend = await board(id, jwt);
    const task = await create(p, jwt, "Фронтовая задача", frontend.columns[0]!.id);
    let current = await board(id, jwt);
    const cmd = randomUUID();
    expect(
      (await configure(p, jwt, { action: "archiveBoard", boardId: id }, current.board.version, cmd)).status,
    ).toBe(200);
    expect((await request(`/api/v1/tasks?projectId=${p}`, jwt)).status).toBe(200);
    const list = await (await request(`/api/v1/tasks?projectId=${p}`, jwt)).json();
    expect(list.some((x: { id: string }) => x.id === task.id)).toBe(false);
    const archived = await get(task, jwt);
    expect(archived.boardArchived).toBe(true);
    expect(
      (
        await request(
          `/api/v1/tasks/${task.id}`,
          jwt,
          "PATCH",
          command({ title: "Не изменять" }, archived.version),
        )
      ).status,
    ).toBe(409);
    expect((await configure(p, jwt, { action: "createBoard", name: "ФРОНТ" })).status).toBe(409);
    current = await board(b.id, jwt);
    expect(
      (await configure(p, jwt, { action: "archiveBoard", boardId: b.id }, current.board.version)).status,
    ).toBe(409);
    const boards = await (await request(`/api/v1/projects/${p}/boards`, jwt)).json();
    const hidden = boards.find((x: Board) => x.id === id);
    expect((await configure(p, jwt, { action: "restoreBoard", boardId: id }, hidden.version)).status).toBe(
      200,
    );
    expect((await get(task, jwt)).id).toBe(task.id);
    await db.query(
      "UPDATE project_members SET role='member',denied=ARRAY['manage_structure'] WHERE project_id=$1 AND user_id=$2",
      [p, FIXTURES.alice],
    );
    expect((await configure(p, jwt, { action: "archiveBoard", boardId: id }, 1, cmd)).status).toBe(403);
    expect((await request(`/api/v1/boards/${id}`, await token("eve"))).status).toBe(404);
  }));
test("column configuration keeps stable identity/state, validates order and rejects nonempty archive", () =>
  fixture(async (p, jwt, b) => {
    let s = await board(b.id, jwt);
    expect(
      (
        await configure(
          p,
          jwt,
          { action: "createColumn", boardId: b.id, name: "Ожидает ответа", state: "doing", tone: "rose" },
          s.board.version,
        )
      ).status,
    ).toBe(200);
    s = await board(b.id, jwt);
    const k = s.columns.find((x) => x.name === "Ожидает ответа")!;
    expect(
      (
        await configure(
          p,
          jwt,
          { action: "renameColumn", boardId: b.id, columnId: k.id, name: "Ожидание", tone: "sand" },
          s.board.version,
        )
      ).status,
    ).toBe(200);
    s = await board(b.id, jwt);
    expect(
      (
        await configure(
          p,
          jwt,
          { action: "reorderColumns", boardId: b.id, ids: s.columns.map((x) => x.id).reverse() },
          s.board.version,
        )
      ).status,
    ).toBe(200);
    s = await board(b.id, jwt);
    expect(s.columns[0]!.id).toBe(k.id);
    const t = await create(p, jwt, "Сохранить при архиве", k.id);
    s = await board(b.id, jwt);
    expect(
      (await configure(p, jwt, { action: "archiveColumn", boardId: b.id, columnId: k.id }, s.board.version))
        .status,
    ).toBe(409);
    expect(
      (
        await configure(
          p,
          jwt,
          { action: "archiveColumn", boardId: b.id, columnId: s.columns.find((x) => x.state === "todo")!.id },
          s.board.version,
        )
      ).status,
    ).toBe(409);
    await db.query("DELETE FROM tasks WHERE id=$1", [t.id]);
    s = await board(b.id, jwt);
    expect(
      (await configure(p, jwt, { action: "archiveColumn", boardId: b.id, columnId: k.id }, s.board.version))
        .status,
    ).toBe(200);
    const all = await (await request(`/api/v1/boards/${b.id}/columns`, jwt)).json();
    expect(all.find((x: { id: string }) => x.id === k.id).archived).toBe(true);
    s = await board(b.id, jwt);
    expect(
      (await configure(p, jwt, { action: "restoreColumn", boardId: b.id, columnId: k.id }, s.board.version))
        .status,
    ).toBe(200);
    expect((await board(b.id, jwt)).columns.find((x) => x.id === k.id)!.state).toBe("doing");
    await expect(db.query("UPDATE board_columns SET state='done' WHERE id=$1", [k.id])).rejects.toMatchObject(
      { code: "23514" },
    );
  }));
test("placement preserves ID/key/fields/links, validates both board revisions and handles competing edits", () =>
  fixture(async (p, jwt, b) => {
    const a = await create(p, jwt, "Первая"),
      z = await create(p, jwt, "Вторая");
    let s = await board(b.id, jwt);
    const target = s.columns[1]!.id;
    const results = await Promise.all([move(a, jwt, s, target), move(z, jwt, s, target)]);
    expect(results.map((x) => x.status).sort()).toEqual([200, 409]);
    const winner = results[0]!.status === 200 ? a : z;
    let moved = await get(winner, jwt);
    expect(moved.key).toBe(winner.key);
    expect(moved.status).toBe("doing");
    const description = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Сохранить контекст" }] }],
    };
    const edited = await request(
      `/api/v1/tasks/${moved.id}`,
      jwt,
      "PATCH",
      command({ description, priority: "high", cover: "blue" }, moved.version),
    );
    expect(edited.status).toBe(200);
    moved = TaskCardSchema.parse(await edited.json());
    const targetTask = winner.id === a.id ? z : a;
    expect(
      (
        await request(
          `/api/v1/tasks/${moved.id}/links`,
          jwt,
          "POST",
          command({ action: "add", kind: "related", targetId: targetTask.id }, moved.version),
        )
      ).status,
    ).toBe(200);
    moved = await get(moved, jwt);
    const made = await configure(p, jwt, { action: "createBoard", name: "Бэк" });
    const dst = await board((await made.json()).boardId, jwt);
    s = await board(b.id, jwt);
    const cmd = randomUUID();
    const input = {
      commandId: cmd,
      expectedVersion: moved.version,
      sourceBoardVersion: s.board.version,
      destinationBoardVersion: dst.board.version,
      payload: { sourceColumnId: moved.columnId, columnId: dst.columns[0]!.id, beforeId: null },
    };
    const send = () => request(`/api/v1/tasks/${moved.id}/placement`, jwt, "POST", input);
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    const after = await get(moved, jwt);
    expect(after.id).toBe(winner.id);
    expect(after.key).toBe(winner.key);
    expect(after.boardId).toBe(dst.board.id);
    const history = await (await request(`/api/v1/tasks/${after.id}/history`, jwt)).json();
    expect(history.entries[0].changes).toEqual(
      expect.arrayContaining([
        { field: "Доска", before: "Основная", after: "Бэк" },
        { field: "Колонка", before: "В работе", after: "Идеи" },
        { field: "Порядок", before: "Прежняя позиция", after: "В конец колонки" },
      ]),
    );
    expect(after.description).toEqual(description);
    expect(after.priority).toBe("high");
    expect(after.cover).toBe("blue");
    const links = await (await request(`/api/v1/tasks/${after.id}/links`, jwt)).json();
    expect(links.links.some((l: { target: { id: string } | null }) => l.target?.id === targetTask.id)).toBe(
      true,
    );
    expect(
      (await move(after, await token("bob"), await board(dst.board.id, jwt), dst.columns[0]!.id)).status,
    ).toBe(403);
    await db.query(
      "UPDATE project_members SET role='member',denied=ARRAY['change_status'] WHERE project_id=$1 AND user_id=$2",
      [p, FIXTURES.alice],
    );
    expect((await send()).status).toBe(403);
    await db.query(
      "UPDATE project_members SET role='member',denied=ARRAY['edit_fields'] WHERE project_id=$1 AND user_id=$2",
      [p, FIXTURES.alice],
    );
    expect((await send()).status).toBe(403);
  }));
test("completion policy rollback and SQL constraints protect task placement", () =>
  fixture(async (p, jwt, b) => {
    let parent = await create(p, jwt, "Родитель");
    const r = await request(
      "/api/v1/tasks",
      jwt,
      "POST",
      command({ projectId: p, parentId: parent.id, title: "Ребёнок" }),
    );
    let child = TaskCardSchema.parse(await r.json());
    child = TaskCardSchema.parse(
      await (
        await request(`/api/v1/tasks/${child.id}`, jwt, "PATCH", command({ status: "done" }, child.version))
      ).json(),
    );
    parent = await get(parent, jwt);
    parent = TaskCardSchema.parse(
      await (
        await request(`/api/v1/tasks/${parent.id}`, jwt, "PATCH", command({ status: "done" }, parent.version))
      ).json(),
    );
    const s = await board(b.id, jwt),
      n = await db.query("SELECT count(*)::int AS n FROM outbox_events WHERE scope_id=$1", [p]);
    expect((await move(child, jwt, s, s.columns[0]!.id)).status).toBe(409);
    expect((await get(child, jwt)).version).toBe(child.version);
    expect((await board(b.id, jwt)).board.version).toBe(s.board.version);
    expect(
      (await db.query("SELECT count(*)::int AS n FROM outbox_events WHERE scope_id=$1", [p])).rows[0].n,
    ).toBe(n.rows[0].n);
    await expect(
      db.query("UPDATE tasks SET column_id=$2 WHERE id=$1", [child.id, s.columns[0]!.id]),
    ).rejects.toMatchObject({ code: "23514" });
  }));
test("numeric rank rebalance keeps ordering and does not overwrite task data", () =>
  fixture(async (p, jwt, b) => {
    const a = await create(p, jwt, "A"),
      z = await create(p, jwt, "Z");
    await db.query("UPDATE tasks SET board_rank=$2 WHERE id=$1", [a.id, "0.000000000001"]);
    let s = await board(b.id, jwt);
    expect((await move(z, jwt, s, s.columns[0]!.id, a.id)).status).toBe(200);
    s = await board(b.id, jwt);
    expect(s.columns[0]!.tasks.map((x) => x.id)).toEqual([z.id, a.id]);
    expect((await get(a, jwt)).title).toBe("A");
    expect((await get(a, jwt)).version).toBe(a.version);
  }));
test("column cursor is stable, totals include all tasks and revisions reject stale pagination", () =>
  fixture(async (p, jwt, b) => {
    for (let i = 0; i < 55; i++)
      await db.query("INSERT INTO tasks(id,organization_id,project_id,title) VALUES($1,$2,$3,$4)", [
        randomUUID(),
        FIXTURES.organization,
        p,
        "Строка " + i,
      ]);
    const s = await board(b.id, jwt),
      k = s.columns[0]!;
    expect(k.stats.total).toBe(55);
    expect(k.tasks).toHaveLength(50);
    expect(k.nextCursor).toBe(k.tasks[49]!.id);
    const result = await request(
      `/api/v1/boards/${b.id}/columns/${k.id}/tasks?version=${s.board.version}&cursor=${k.nextCursor}`,
      jwt,
    );
    expect(result.status).toBe(200);
    const tail = await result.json();
    expect(tail.tasks).toHaveLength(5);
    expect(new Set([...k.tasks, ...tail.tasks].map((x) => x.id)).size).toBe(55);
    await create(p, jwt, "Новая");
    expect(
      (
        await request(
          `/api/v1/boards/${b.id}/columns/${k.id}/tasks?version=${s.board.version}&cursor=${k.nextCursor}`,
          jwt,
        )
      ).status,
    ).toBe(409);
  }));
