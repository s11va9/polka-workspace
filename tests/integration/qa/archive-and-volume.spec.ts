import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { PolkaClient } from "@polka/api-client";
import {
  ProjectSchema,
  BoardSchema,
  BoardSnapshotSchema,
  TaskCardSchema,
  TaskQueryPageSchema,
  type QuerySpec,
  z,
} from "@polka/contracts";
import {
  apiURL,
  request,
  token,
  FIXTURES,
  command,
  scratchProject,
  dropScratchProject,
} from "../../helpers.js";
afterAll(() => pool.end());
// QA 2026-10-20: an archived project is read-only through every door, and big projects show every task.

it("every write channel refuses changes in an archived project and nothing changes", async () => {
  const p = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const alice = await token();
    const t = TaskCardSchema.parse(
      await (
        await request("/api/v1/tasks", alice, "POST", command({ projectId: p.projectId, title: "До архива" }))
      ).json(),
    );
    const board = BoardSchema.parse(
      (await (await request(`/api/v1/projects/${p.projectId}/boards`, alice)).json())[0],
    );
    const snap = BoardSnapshotSchema.parse(await (await request(`/api/v1/boards/${board.id}`, alice)).json());
    const other = snap.columns.find((c) => c.id !== t.columnId)!;
    const project = z
      .array(ProjectSchema)
      .parse(await (await request("/api/v1/projects", alice)).json())
      .find((x) => x.id === p.projectId)!;
    const archived = await request(
      `/api/v1/projects/${p.projectId}`,
      alice,
      "PATCH",
      command({ archived: true }, project.version),
    );
    expect(archived.status).toBe(200);
    const id = t.id;
    const attempts: [string, string, string, unknown][] = [
      ["create task", "POST", "/api/v1/tasks", command({ projectId: p.projectId, title: "После архива" })],
      ["edit task", "PATCH", `/api/v1/tasks/${id}`, command({ title: "Изменено" }, t.version)],
      [
        "checklist",
        "POST",
        `/api/v1/tasks/${id}/checklist`,
        command({ action: "add", text: "пункт" }, t.version),
      ],
      [
        "chat",
        "POST",
        `/api/v1/tasks/${id}/chat`,
        command({
          action: "send",
          clientMessageId: randomUUID(),
          text: "привет",
          mentions: [],
          replyTo: null,
        }),
      ],
      [
        "follow other",
        "POST",
        `/api/v1/tasks/${id}/followers`,
        command({ userId: FIXTURES.bob, following: true }),
      ],
      ["trash", "POST", `/api/v1/tasks/${id}/lifecycle`, command({ action: "trash" }, t.version)],
      [
        "clock",
        "POST",
        `/api/v1/tasks/${id}/clocks/commands`,
        { commandId: randomUUID(), expectedVersion: 0, payload: { kind: "stopwatch", action: "start" } },
      ],
      [
        "move",
        "POST",
        `/api/v1/tasks/${id}/placement`,
        {
          commandId: randomUUID(),
          expectedVersion: t.version,
          sourceBoardVersion: snap.board.version,
          destinationBoardVersion: snap.board.version,
          payload: { sourceColumnId: t.columnId, columnId: other.id, beforeId: null },
        },
      ],
      [
        "new board",
        "POST",
        `/api/v1/projects/${p.projectId}/board-commands`,
        command({ action: "createBoard", name: "Новая" }),
      ],
      [
        "new field",
        "POST",
        `/api/v1/projects/${p.projectId}/fields`,
        command({ name: "Поле " + randomUUID().slice(0, 4), type: "text", showOnCard: true }),
      ],
      [
        "bulk",
        "POST",
        `/api/v1/projects/${p.projectId}/task-bulk`,
        {
          rows: [{ taskId: id, commandId: randomUUID(), expectedVersion: t.version }],
          payload: { priority: "high" },
        },
      ],
      [
        "invite",
        "POST",
        `/api/v1/projects/${p.projectId}/invitations`,
        command({ email: "qa-" + randomUUID().slice(0, 6) + "@example.com", role: "member" }),
      ],
    ];
    const accepted: string[] = [];
    for (const [name, method, path, body] of attempts) {
      const r = await request(path, alice, method, body);
      // Bulk answers 200 with per-row results; any row that is "ok" counts as accepted.
      if (r.status < 300) {
        const text = await r.text();
        if (name !== "bulk" || /"ok"\s*:\s*true|"status"\s*:\s*"ok"/.test(text))
          accepted.push(`${name} → ${r.status}`);
      }
    }
    expect(accepted, "writes accepted in an archived project").toEqual([]);
    const after = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${id}`, alice)).json());
    expect(after).toMatchObject({
      title: "До архива",
      version: t.version,
      priority: t.priority,
      columnId: t.columnId,
    });
  } finally {
    await dropScratchProject(p.projectId);
  }
});

it("a column with 120 cards shows all of them across pages, and the project counts all 120", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const alice = await token();
    const board = BoardSchema.parse(
      (await (await request(`/api/v1/projects/${p.projectId}/boards`, alice)).json())[0],
    );
    const first = BoardSnapshotSchema.parse(
      await (await request(`/api/v1/boards/${board.id}`, alice)).json(),
    );
    const column = first.columns.find((c) => c.state === "todo")!;
    for (let start = 0; start < 120; start += 20)
      await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          request(
            "/api/v1/tasks",
            alice,
            "POST",
            command({
              projectId: p.projectId,
              title: `Пачка ${String(start + i).padStart(3, "0")}`,
              columnId: column.id,
            }),
          ),
        ),
      );
    const snap = BoardSnapshotSchema.parse(await (await request(`/api/v1/boards/${board.id}`, alice)).json());
    const col = snap.columns.find((c) => c.id === column.id)!;
    expect(col.stats.total).toBe(120);
    const seen = new Set(col.tasks.map((t) => t.id));
    let cursor = col.nextCursor;
    while (cursor) {
      const page = z
        .object({ tasks: z.array(z.object({ id: z.string() })), nextCursor: z.string().nullable() })
        .parse(
          await (
            await request(
              `/api/v1/boards/${board.id}/columns/${column.id}/tasks?version=${snap.board.version}&cursor=${cursor}`,
              alice,
            )
          ).json(),
        );
      for (const t of page.tasks) {
        expect(seen.has(t.id), "a card repeats across pages").toBe(false);
        seen.add(t.id);
      }
      cursor = page.nextCursor;
    }
    expect(seen.size).toBe(120);
    const shelf = z.array(ProjectSchema).parse(await (await request("/api/v1/projects", alice)).json());
    expect(shelf.find((x) => x.id === p.projectId)?.taskCount).toBe(120);
    // The project query (list/table) pages through all of them as well.
    let total = 0,
      next: string | null | undefined = undefined;
    const ids = new Set<string>();
    do {
      const page = TaskQueryPageSchema.parse(
        await (
          await request(`/api/v1/projects/${p.projectId}/task-query`, alice, "POST", {
            spec: { all: [], any: [], sort: { field: "title", direction: "asc" } },
            ...(next ? { cursor: next } : {}),
          })
        ).json(),
      );
      total = page.total;
      for (const t of page.tasks) ids.add(t.id);
      next = page.nextCursor;
    } while (next);
    expect(total).toBe(120);
    expect(ids.size).toBe(120);
  } finally {
    await dropScratchProject(p.projectId);
  }
});

// QA-BUG-2: the compact list stays bounded. Both pickers use useTaskChoices with a paged project query.
it("task pickers page through all candidates and can link and attach tasks past the first 100", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const alice = await token();
    const client = new PolkaClient(apiURL, async () => alice);
    // Equal timestamps straddle page boundaries. The two oldest tasks are deterministic.
    const seeded = await pool.query<{ id: string }>(
      `INSERT INTO tasks(id,organization_id,project_id,title,created_by,updated_at)
       SELECT gen_random_uuid(),$1,$2,'Кандидат '||n,$3,now()-greatest(n-108,0)*interval '1 second'
       FROM generate_series(1,110) n RETURNING id`,
      [FIXTURES.organization, p.projectId, FIXTURES.alice],
    );
    const compact = await client.tasks(p.projectId);
    expect(compact).toHaveLength(100);
    const spec: QuerySpec = { all: [], any: [], sort: { field: "updatedAt", direction: "desc" } };
    let page = await client.queryTasks(p.projectId, { spec });
    const choices: typeof page.tasks = [];
    for (;;) {
      expect(page.total).toBe(110);
      expect(page.tasks.length).toBeGreaterThan(0);
      expect(page.tasks.length).toBeLessThanOrEqual(100);
      choices.push(...page.tasks);
      expect(choices.length).toBeLessThanOrEqual(110);
      if (!page.nextCursor) break;
      page = await client.queryTasks(p.projectId, { spec, cursor: page.nextCursor });
    }
    expect(choices).toHaveLength(110);
    expect(new Set(choices.map((t) => t.id))).toEqual(new Set(seeded.rows.map((t) => t.id)));
    const source = choices[0]!,
      target = choices[108]!,
      child = choices[109]!;
    expect([target.title, child.title]).toEqual(["Кандидат 109", "Кандидат 110"]);
    expect(compact.some((t) => t.id === target.id || t.id === child.id)).toBe(false);
    for (const [term, id] of [
      [target.title, target.id],
      [child.key, child.id],
    ] as const) {
      const found = await client.queryTasks(p.projectId, {
        spec: {
          ...spec,
          any: [
            { kind: "text", field: "title", op: "contains", value: term },
            { kind: "text", field: "key", op: "contains", value: term },
          ],
        },
      });
      expect(found.tasks.map((t) => t.id)).toContain(id);
    }
    await client.editTaskLinks(source.id, {
      commandId: randomUUID(),
      expectedVersion: source.version,
      payload: { action: "add", kind: "related", targetId: target.id },
    });
    expect((await client.taskLinks(source.id)).links[0]?.target?.id).toBe(target.id);
    await client.updateTask(child.id, {
      commandId: randomUUID(),
      expectedVersion: child.version,
      payload: { parentId: source.id },
    });
    expect((await client.taskStructure(source.id)).children.map((t) => t.id)).toEqual([child.id]);
  } finally {
    await dropScratchProject(p.projectId);
  }
});
