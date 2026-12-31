import { test, expect, afterAll } from "vitest";
import { Pool } from "pg";
import WebSocket from "ws";
import { cpus, totalmem } from "node:os";
import { TaskCardSchema } from "@polka/contracts";
import {
  request,
  token,
  scratchProject,
  dropScratchProject,
  command,
  FIXTURES,
  withGlobalRole,
  apiURL,
} from "../../helpers.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
afterAll(() => db.end());
const wsURL = apiURL.replace(/^http/, "ws") + "/api/v1/events";
type Frame = {
  type: string;
  scopeId?: string;
  userIds?: string[];
  total?: number;
  event?: { scopeId: string; correlationId: string; payload: Record<string, string> };
};
const pause = (n: number) => new Promise((r) => setTimeout(r, n));
async function until(f: () => boolean, ms = 10000) {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error("realtime wait timed out");
    await pause(20);
  }
}
async function connect(jwt: string) {
  const frames: Frame[] = [];
  const s = new WebSocket(wsURL);
  s.on("message", (r) => {
    try {
      frames.push(JSON.parse(String(r)));
    } catch {}
  });
  await new Promise<void>((resolve, reject) => {
    s.once("open", resolve);
    s.once("error", reject);
  });
  s.send(JSON.stringify({ token: jwt }));
  await until(() => frames.some((f) => f.type === "ready") || s.readyState === WebSocket.CLOSED, 6000);
  if (s.readyState !== WebSocket.OPEN) throw new Error("realtime authentication failed");
  return { s, frames };
}
async function create(projectId: string, jwt: string, title: string) {
  const r = await request("/api/v1/tasks", jwt, "POST", command({ projectId, title }));
  expect(r.status).toBe(201);
  return TaskCardSchema.parse(await r.json());
}
test("batched recipients use current permissions after a lost membership hint and deliver personal hints only to their actor", async () => {
  const p = await scratchProject(
      [
        [FIXTURES.alice, "manager"],
        [FIXTURES.bob, "member"],
      ],
      undefined,
      db,
    ),
    alice = await token(),
    bob = await token("bob"),
    eve = await token("eve");
  const clients = [];
  try {
    const a = await connect(alice),
      b = await connect(bob),
      e = await connect(eve);
    clients.push(a, b, e);
    const first = await create(p.projectId, alice, "До отзыва");
    await until(() => b.frames.some((f) => f.event?.payload.taskId === first.id));
    expect(e.frames.some((f) => f.event?.payload.taskId === first.id)).toBe(false);
    // Delete without producing a notification: cached scope cannot authorize a later payload.
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    const next = await create(p.projectId, alice, "После отзыва");
    await until(() => a.frames.some((f) => f.event?.payload.taskId === next.id));
    await until(() => b.frames.some((f) => f.type === "scope_revoked" && f.scopeId === p.projectId));
    expect(b.frames.some((f) => f.event?.payload.taskId === next.id)).toBe(false);
    const favorite = command({ kind: "project", id: p.projectId, action: "favorite" });
    expect((await request("/api/v1/me/personal", alice, "POST", favorite)).status).toBe(200);
    await until(() => a.frames.some((f) => f.event?.correlationId === favorite.commandId));
    expect(b.frames.some((f) => f.event?.correlationId === favorite.commandId)).toBe(false);
    expect((await request("/health/realtime", bob)).status).toBe(403);
  } finally {
    for (const c of clients) c.s.close();
    await dropScratchProject(p.projectId, db);
  }
}, 30000);
test("1000 real sockets: one fresh scope SQL query per event instead of one per socket", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token(),
    clients: Awaited<ReturnType<typeof connect>>[] = [];
  try {
    await withGlobalRole(FIXTURES.alice, "admin", async () => {
      const started = Date.now();
      for (let i = 0; i < 40; i++)
        clients.push(...(await Promise.all(Array.from({ length: 25 }, () => connect(jwt)))));
      expect(clients).toHaveLength(1000);
      const stats = async () => {
        const r = await request("/health/realtime", jwt);
        expect(r.status).toBe(200);
        return r.json() as Promise<{
          connections: number;
          recipientQueries: number;
          scopeQueries: Record<string, number>;
          backpressureCloses: number;
        }>;
      };
      const initial = await stats();
      expect(initial.connections).toBeGreaterThanOrEqual(1000);
      const latencies: number[] = [];
      for (let i = 0; i < 20; i++) {
        const begin = Date.now(),
          cmd = command({ projectId: p.projectId, title: "Fanout " + i });
        const r = await request("/api/v1/tasks", jwt, "POST", cmd);
        expect(r.status).toBe(201);
        await until(() =>
          clients.every((c) => c.frames.some((f) => f.event?.correlationId === cmd.commandId)),
        );
        latencies.push(Date.now() - begin);
      }
      const final = await stats(),
        queries = (final.scopeQueries[p.projectId] ?? 0) - (initial.scopeQueries[p.projectId] ?? 0);
      expect(queries).toBeGreaterThanOrEqual(20);
      expect(queries).toBeLessThanOrEqual(24);
      expect(final.backpressureCloses - initial.backpressureCloses).toBe(0);
      const sorted = [...latencies].sort((a, b) => a - b);
      console.log(
        "F019_FANOUT " +
          JSON.stringify({
            at: new Date().toISOString(),
            sockets: clients.length,
            distinctActors: 1,
            events: 20,
            verifiedDeliveries: 20000,
            scopeSqlQueries: queries,
            durationMs: Date.now() - started,
            allRecipientEventMs: { p50: sorted[9], p95: sorted[18], max: sorted[19] },
            node: process.version,
            cpu: cpus()[0]?.model,
            hostCpuCount: cpus().length,
            hostMemoryBytes: totalmem(),
            profile:
              "one actor / 1000 authenticated sockets; 20 task-created hints, current ACL SQL on each event, includes worker dispatch; no production capacity claim",
          }),
      );
    });
  } finally {
    for (const c of clients) c.s.close();
    await dropScratchProject(p.projectId, db);
  }
}, 120000);

test("presence is scoped, deduplicated, leaves on close and rechecks lost ACL hints within one sweep", async () => {
  const p = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    db,
  );
  const clients: Awaited<ReturnType<typeof connect>>[] = [];
  try {
    const a = await connect(await token()),
      b = await connect(await token("bob")),
      e = await connect(await token("eve"));
    clients.push(a, b, e);
    for (const c of clients) c.s.send(JSON.stringify({ type: "presence", scopeId: p.projectId }));
    await until(() => a.frames.some((f) => f.type === "presence" && f.total === 2));
    await until(() => e.frames.some((f) => f.type === "scope_revoked"));
    expect(e.frames.filter((f) => f.type === "presence")).toHaveLength(0);
    const latest = () => a.frames.filter((f) => f.type === "presence").at(-1)!;
    expect(latest().userIds?.sort()).toEqual([FIXTURES.alice, FIXTURES.bob].sort());
    const duplicate = await connect(await token("bob"));
    clients.push(duplicate);
    duplicate.s.send(JSON.stringify({ type: "presence", scopeId: p.projectId }));
    await until(() => duplicate.frames.some((f) => f.type === "presence" && f.total === 2));
    duplicate.s.close();
    const marker = a.frames.length;
    b.s.send(JSON.stringify({ type: "presence_leave" }));
    await until(() => a.frames.slice(marker).some((f) => f.type === "presence" && f.total === 1));
    b.s.send(JSON.stringify({ type: "presence", scopeId: p.projectId }));
    await until(() => latest().total === 2);
    await db.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      p.projectId,
      FIXTURES.bob,
    ]);
    const since = Date.now();
    await until(() => b.frames.some((f) => f.type === "scope_revoked" && f.scopeId === p.projectId), 8000);
    await until(() => latest().total === 1);
    expect(Date.now() - since).toBeLessThan(7500);
    // Client-supplied identity cannot spoof the roster.
    e.s.send(JSON.stringify({ type: "presence", scopeId: p.projectId, userId: FIXTURES.alice }));
    await until(() => e.s.readyState === WebSocket.CLOSED);
  } finally {
    for (const c of clients) c.s.close();
    await dropScratchProject(p.projectId, db);
  }
}, 20000);
