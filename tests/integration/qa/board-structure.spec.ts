import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  BoardSchema,
  BoardSnapshotSchema,
  BoardResultSchema,
  TaskCardSchema,
  type BoardSnapshot,
  type TaskCard,
} from "@polka/contracts";
import { request, token, FIXTURES, command, scratchProject, dropScratchProject } from "../../helpers.js";
afterAll(() => pool.end());
// QA 2026-10-20: reorganizing a board never makes a task disappear, and the task's status and its column
// always tell the same story.
async function withBoard(run: (p: string, alice: string, board: BoardSnapshot) => Promise<void>) {
  const p = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const alice = await token();
    const b = BoardSchema.parse(
      (await (await request(`/api/v1/projects/${p.projectId}/boards`, alice)).json())[0],
    );
    await run(p.projectId, alice, await snapshot(b.id, alice));
  } finally {
    await dropScratchProject(p.projectId);
  }
}
async function snapshot(id: string, jwt: string) {
  return BoardSnapshotSchema.parse(await (await request(`/api/v1/boards/${id}`, jwt)).json());
}
const configure = (p: string, jwt: string, payload: Record<string, unknown>, version?: number) =>
  request(`/api/v1/projects/${p}/board-commands`, jwt, "POST", {
    commandId: randomUUID(),
    ...(version ? { expectedVersion: version } : {}),
    payload,
  });
async function newTask(p: string, jwt: string, extra: Record<string, unknown> = {}) {
  const r = await request(
    "/api/v1/tasks",
    jwt,
    "POST",
    command({ projectId: p, title: "Задача " + randomUUID(), ...extra }),
  );
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
const card = async (id: string, jwt: string) =>
  TaskCardSchema.parse(await (await request(`/api/v1/tasks/${id}`, jwt)).json());
const where = (s: BoardSnapshot, id: string) => s.columns.find((c) => c.tasks.some((t) => t.id === id));
const move = (t: TaskCard, jwt: string, s: BoardSnapshot, columnId: string) =>
  request(`/api/v1/tasks/${t.id}/placement`, jwt, "POST", {
    commandId: randomUUID(),
    expectedVersion: t.version,
    sourceBoardVersion: s.board.version,
    destinationBoardVersion: s.board.version,
    payload: { sourceColumnId: t.columnId, columnId, beforeId: null },
  });

it("status and column agree: a status edit moves the card, a move into a done column completes it", async () =>
  withBoard(async (p, alice, s) => {
    const t = await newTask(p, alice);
    expect(s.columns.find((c) => c.id === t.columnId)?.state).toBe(t.status);
    const done = await request(
      `/api/v1/tasks/${t.id}`,
      alice,
      "PATCH",
      command({ status: "done" }, t.version),
    );
    expect(done.status).toBe(200);
    let after = await snapshot(s.board.id, alice);
    expect(where(after, t.id)?.state).toBe("done");
    const reopened = await card(t.id, alice);
    const todo = after.columns.find((c) => c.state === "todo" && !c.archived)!;
    expect((await move(reopened, alice, after, todo.id)).status).toBe(200);
    after = await snapshot(s.board.id, alice);
    expect(where(after, t.id)?.id).toBe(todo.id);
    expect((await card(t.id, alice)).status).toBe("todo");
  }));

it("archiving a column with cards never loses them; archiving the last column is refused", async () =>
  withBoard(async (p, alice, s) => {
    const column = s.columns.find((c) => c.state === "doing")!;
    const t = await newTask(p, alice, { columnId: column.id });
    const archive = await configure(
      p,
      alice,
      { action: "archiveColumn", boardId: s.board.id, columnId: column.id },
      s.board.version,
    );
    // Either refused while cards are inside, or the card stays reachable on the board.
    if (archive.status === 200) {
      const after = await snapshot(s.board.id, alice);
      expect(where(after, t.id), "card must stay visible somewhere on the board").toBeDefined();
    } else expect(archive.status).toBe(409);
    expect((await request(`/api/v1/tasks/${t.id}`, alice)).status).toBe(200);
    // Archive every remaining column: the last one must stay.
    let current = await snapshot(s.board.id, alice);
    const statuses: number[] = [];
    for (const c of current.columns.filter((x) => !x.archived)) {
      current = await snapshot(s.board.id, alice);
      const r = await configure(
        p,
        alice,
        { action: "archiveColumn", boardId: s.board.id, columnId: c.id },
        current.board.version,
      );
      statuses.push(r.status);
    }
    current = await snapshot(s.board.id, alice);
    expect(
      current.columns.filter((c) => !c.archived).length,
      `archive replies ${statuses.join(",")}`,
    ).toBeGreaterThan(0);
    expect(where(current, t.id), "card must stay visible after column archiving").toBeDefined();
  }));

it("a status with no active column of that state still lands the card in a visible column", async () =>
  withBoard(async (p, alice, s) => {
    const done = s.columns.filter((c) => c.state === "done");
    let version = s.board.version;
    for (const c of done) {
      const r = await configure(
        p,
        alice,
        { action: "archiveColumn", boardId: s.board.id, columnId: c.id },
        version,
      );
      if (r.status === 200) version = BoardResultSchema.parse(await r.json()).version;
    }
    const t = await newTask(p, alice);
    const r = await request(`/api/v1/tasks/${t.id}`, alice, "PATCH", command({ status: "done" }, t.version));
    expect([200, 409]).toContain(r.status);
    const after = await snapshot(s.board.id, alice);
    expect(where(after, t.id), `PATCH status=done replied ${r.status}`).toBeDefined();
  }));

it("column and board names: 80 characters accepted, 81 and blank refused", async () =>
  withBoard(async (p, alice, s) => {
    const ok = await configure(
      p,
      alice,
      { action: "createColumn", boardId: s.board.id, name: "К".repeat(80), state: "doing", tone: "blue" },
      s.board.version,
    );
    expect(ok.status).toBe(200);
    const v = BoardResultSchema.parse(await ok.json()).version;
    for (const name of ["К".repeat(81), "   "])
      expect(
        (
          await configure(
            p,
            alice,
            { action: "createColumn", boardId: s.board.id, name, state: "doing", tone: "blue" },
            v,
          )
        ).status,
        name.slice(0, 5),
      ).toBe(400);
    expect((await configure(p, alice, { action: "createBoard", name: "Д".repeat(81) })).status).toBe(400);
    expect((await configure(p, alice, { action: "createBoard", name: "Д".repeat(80) })).status).toBe(200);
  }));

it("archiving a board keeps its cards in the project's task list and their cards readable", async () =>
  withBoard(async (p, alice) => {
    const extra = BoardResultSchema.parse(
      await (await configure(p, alice, { action: "createBoard", name: "Вторая" })).json(),
    );
    const second = await snapshot(extra.boardId, alice);
    const t = await newTask(p, alice, { boardId: extra.boardId });
    const archived = await configure(
      p,
      alice,
      { action: "archiveBoard", boardId: extra.boardId },
      second.board.version,
    );
    expect([200, 409]).toContain(archived.status);
    const read = await request(`/api/v1/tasks/${t.id}`, alice);
    expect(read.status).toBe(200);
    const list = (await (await request("/api/v1/tasks?projectId=" + p, alice)).json()) as { id: string }[];
    expect(
      list.map((x) => x.id),
      "a task on an archived board must not vanish from the project",
    ).toContain(t.id);
  }));

it("checklist items: 300 characters accepted, 301 and blank refused; chat text: blank and over 8000 refused", async () =>
  withBoard(async (p, alice) => {
    const t = await newTask(p, alice);
    const add = (text: string, version: number) =>
      request(`/api/v1/tasks/${t.id}/checklist`, alice, "POST", command({ action: "add", text }, version));
    const ok = await add("п".repeat(300), t.version);
    expect(ok.status).toBeLessThan(300);
    const v = (await card(t.id, alice)).version;
    for (const text of ["п".repeat(301), "   "])
      expect((await add(text, v)).status, text.slice(0, 3)).toBe(400);
    const send = (text: string) =>
      request(
        `/api/v1/tasks/${t.id}/chat`,
        alice,
        "POST",
        command({ action: "send", clientMessageId: randomUUID(), text, mentions: [], replyTo: null }),
      );
    expect((await send("ок")).status).toBeLessThan(300);
    for (const text of ["", "   ", "с".repeat(8001)])
      expect((await send(text)).status, String(text.length)).toBe(400);
    expect((await send("с".repeat(8000))).status).toBeLessThan(300);
  }));
