import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { ChatPageSchema, ChatResultSchema, TaskCardSchema } from "@polka/contracts";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  command,
  FIXTURES,
  waitFor,
} from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
const make = async (p: string, jwt: string, title = "Обсуждение") =>
  TaskCardSchema.parse(
    await (await request("/api/v1/tasks", jwt, "POST", command({ projectId: p, title }))).json(),
  );
const send = (text: string, mentions: string[] = [], replyTo: string | null = null) =>
  command({ action: "send", clientMessageId: randomUUID(), text, mentions, replyTo });
const chat = (id: string, jwt: string, body: object) =>
  request(`/api/v1/tasks/${id}/chat`, jwt, "POST", body);
const read = async (id: string, jwt: string, q = "") =>
  ChatPageSchema.parse(await (await request(`/api/v1/tasks/${id}/chat${q}`, jwt)).json());
test("a chat reader waiting on a task cannot block its writer on the board", async () => {
  const project = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db);
  const writer = await db.connect();
  let reader: Promise<Response> | undefined;
  try {
    const jwt = await token();
    const task = await make(project.projectId, jwt);
    await writer.query("BEGIN");
    const lock = await writer.query(
      "SELECT board_id,pg_backend_pid() AS pid FROM tasks WHERE id=$1 FOR UPDATE",
      [task.id],
    );
    reader = request(`/api/v1/tasks/${task.id}/chat`, jwt);
    await waitFor(async () => {
      const waiting = await db.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))", [
        lock.rows[0].pid,
      ]);
      return !!waiting.rowCount;
    });
    // NOWAIT makes the old lock inversion fail deterministically, without timing a deadlock.
    await writer.query("SELECT id FROM project_boards WHERE id=$1 FOR UPDATE NOWAIT", [
      lock.rows[0].board_id,
    ]);
    await writer.query("COMMIT");
    expect((await reader).status).toBe(200);
  } finally {
    await writer.query("ROLLBACK");
    writer.release();
    await reader?.catch(() => undefined);
    await dropScratchProject(project.projectId, db);
  }
});
test("concurrent clientMessageId is exactly one durable message; current source ACL guards replay and mention references", async () => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
        [FIXTURES.eve, "guest"],
      ],
      undefined,
      db,
    ),
    alice = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  try {
    const t = await make(p.projectId, alice),
      s = send("Готово <script>alert(1)</script>", [FIXTURES.bob]);
    const results = await Promise.all([
      chat(t.id, alice, s),
      chat(t.id, alice, { ...s, commandId: randomUUID() }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const ids = await Promise.all(results.map(async (r) => ChatResultSchema.parse(await r.json())));
    expect(ids[0]!.id).toBe(ids[1]!.id);
    const page = await read(t.id, bob);
    expect(page.messages).toHaveLength(1);
    expect(page.unreadCount).toBe(1);
    expect(page.messages[0]!.mentions[0]!.id).toBe(FIXTURES.bob);
    expect(page.messages[0]!.text).toBe(s.payload.text);
    expect(page.lastSequence).toBe(1);
    expect(
      (await chat(t.id, alice, { ...s, commandId: randomUUID(), payload: { ...s.payload, text: "Подмена" } }))
        .status,
    ).toBe(409);
    expect((await chat(t.id, alice, send("Чужое упоминание", [randomUUID()]))).status).toBe(400);
    expect((await chat(t.id, eve, send("Гость"))).status).toBe(404);
    expect((await request(`/api/v1/tasks/${t.id}/chat`, eve)).status).toBe(404);
    await db.query(
      "UPDATE project_members SET denied=ARRAY['comment']::text[] WHERE project_id=$1 AND user_id=$2",
      [p.projectId, FIXTURES.bob],
    );
    expect((await chat(t.id, bob, send("Нет права comment"))).status).toBe(403);
    expect((await read(t.id, bob)).messages).toHaveLength(1);
    await db.query("UPDATE project_members SET denied='{}' WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    const unseen = await scratchProject([[FIXTURES.bob, "manager"]], undefined, db);
    try {
      const other = await make(unseen.projectId, bob);
      expect((await request(`/api/v1/tasks/${other.id}/chat`, alice)).status).toBe(404);
      expect((await chat(other.id, alice, send("Чужой"))).status).toBe(404);
    } finally {
      await dropScratchProject(unseen.projectId, db);
    }
    expect(
      (
        await db.query(
          "SELECT count(*)::int n FROM outbox_events WHERE event->>'eventType'='message.created' AND event->'payload'->>'taskId'=$1",
          [t.id],
        )
      ).rows[0]!.n,
    ).toBe(1);
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.alice,
    ]);
    expect((await chat(t.id, alice, s)).status).toBe(404);
    expect((await request(`/api/v1/tasks/${t.id}/chat`, alice)).status).toBe(404);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
test("threads retain canonical references, edit/delete ownership and versions, reaction state, monotonic read and archive guard", async () => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    alice = await token(),
    bob = await token("bob");
  try {
    const t = await make(p.projectId, alice),
      root = ChatResultSchema.parse(await (await chat(t.id, alice, send("Корень"))).json());
    const reply = ChatResultSchema.parse(await (await chat(t.id, bob, send("Ответ", [], root.id))).json());
    await chat(t.id, alice, send("Ответ на ответ", [], reply.id));
    let page = await read(t.id, alice);
    expect(page.messages).toHaveLength(1);
    expect(page.messages[0]!.replyCount).toBe(2);
    const thread = await read(t.id, alice, "?threadId=" + root.id);
    expect(thread.root!.id).toBe(root.id);
    expect(thread.messages.map((m) => m.rootId)).toEqual([root.id, root.id]);
    const foreign = await make(p.projectId, alice, "Другая");
    expect((await chat(foreign.id, alice, send("Чужой тред", [], root.id))).status).toBe(404);
    expect((await request(`/api/v1/tasks/${foreign.id}/chat?threadId=${root.id}`, alice)).status).toBe(404);
    const edit = command(
      { action: "edit", messageId: root.id, text: "Обновлено", mentions: [] },
      root.version,
    );
    expect((await chat(t.id, bob, edit)).status).toBe(403);
    expect((await chat(t.id, alice, edit)).status).toBe(200);
    expect((await chat(t.id, alice, edit)).status).toBe(200);
    expect((await chat(t.id, alice, { ...edit, commandId: randomUUID() })).status).toBe(409);
    page = await read(t.id, bob);
    const m = page.messages[0]!;
    const reaction = command({ action: "react", messageId: m.id, emoji: "👍", active: true }, m.version);
    expect((await chat(t.id, bob, reaction)).status).toBe(200);
    expect((await chat(t.id, bob, reaction)).status).toBe(200);
    const reacted = (await read(t.id, bob)).messages[0]!;
    expect(reacted.reactions).toEqual([{ emoji: "👍", count: 1, mine: true }]);
    expect((await chat(t.id, bob, command({ action: "read", sequence: 999 }))).status).toBe(400);
    await chat(t.id, bob, command({ action: "read", sequence: 3 }));
    await chat(t.id, bob, command({ action: "read", sequence: 1 }));
    expect((await read(t.id, bob)).readSequence).toBe(3);
    expect((await read(t.id, bob)).unreadCount).toBe(0);
    const del = command({ action: "delete", messageId: root.id }, reacted.version);
    expect((await chat(t.id, bob, del)).status).toBe(403);
    expect((await chat(t.id, alice, del)).status).toBe(200);
    expect((await chat(t.id, alice, del)).status).toBe(200);
    page = await read(t.id, alice);
    expect(page.messages[0]!.deleted).toBe(true);
    expect(page.messages[0]!.text).toBe("");
    expect(page.messages[0]!.reactions).toEqual([]);
    expect((await read(t.id, alice, "?threadId=" + root.id)).messages).toHaveLength(2);
    expect(
      (
        await request(
          `/api/v1/tasks/${t.id}/lifecycle`,
          alice,
          "POST",
          command({ action: "archive" }, t.version),
        )
      ).status,
    ).toBe(200);
    expect((await chat(t.id, alice, send("В архив"))).status).toBe(409);
    expect((await read(t.id, alice)).messages[0]!.deleted).toBe(true);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
test("bounded history pagination has stable sequence despite equal timestamps and replies", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    alice = await token();
  try {
    const t = await make(p.projectId, alice);
    for (let i = 0; i < 53; i++) expect((await chat(t.id, alice, send("Сообщение " + i))).status).toBe(200);
    const first = await read(t.id, alice);
    expect(first.messages).toHaveLength(50);
    expect(first.lastSequence).toBe(53);
    expect(first.nextBefore).toBe(4);
    const old = await read(t.id, alice, "?before=" + first.nextBefore);
    expect(old.messages.map((m) => m.sequence)).toEqual([1, 2, 3]);
    expect(old.nextBefore).toBeNull();
    expect(new Set([...old.messages, ...first.messages].map((m) => m.id)).size).toBe(53);
  } finally {
    await dropScratchProject(p.projectId, db);
  }
});
