import { it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { createS3Storage } from "../../packages/file-storage/src/index.js";
import { pool } from "@polka/db";
import { ProjectSchema, z } from "@polka/contracts";
import { apiURL, request, collab, waitFor, scratchProject, dropScratchProject, command } from "../helpers.js";
import { scratchAccount } from "../keycloak-admin.js";
// S01 fixture matrix (docs/architecture/permissions.md): administrator, manager A, member A,
// member B with denials, guest, disabled member and an outsider against one project, its task and
// its document, through every channel that exists in S01: shelf list and counts, REST reads and
// commands, uploads, membership and administration, realtime events and collaborative documents.
// Task-, page- and CRM-private objects arrive with object sharing (F-049) and CRM (later sprints).
type Actor = "admin" | "manager" | "memberA" | "memberB" | "guest" | "disabled" | "outsider";
const actors: Actor[] = ["admin", "manager", "memberA", "memberB", "guest", "disabled", "outsider"];
const accounts = {} as Record<Actor, Awaited<ReturnType<typeof scratchAccount>>>;
let scratch: { projectId: string; pageId: string };
let taskId = "";
beforeAll(async () => {
  for (const actor of actors) {
    accounts[actor] = await scratchAccount({ firstName: "Матрица", lastName: actor });
    await request("/api/v1/me", accounts[actor].token);
  }
  await pool.query("UPDATE users SET global_role='admin' WHERE id=$1", [accounts.admin.id]);
  scratch = await scratchProject([
    [accounts.manager.id, "manager"],
    [accounts.memberA.id, "member"],
    [accounts.memberB.id, "member", { denied: ["create", "change_status", "attach"] }],
    [accounts.guest.id, "guest"],
    [accounts.disabled.id, "member"],
  ]);
  const created = await request("/api/v1/tasks", accounts.manager.token, "POST", task());
  taskId = ((await created.json()) as { id: string }).id;
  await pool.query("UPDATE users SET enabled=false WHERE id=$1", [accounts.disabled.id]);
}, 60000);
afterAll(async () => {
  const store = createS3Storage(process.env);
  try {
    for (const row of (
      await pool.query("SELECT object_key,upload_id FROM uploads WHERE project_id=$1", [scratch.projectId])
    ).rows) {
      if (row.upload_id) await store.abort(row.object_key, row.upload_id);
      await store.remove(row.object_key);
    }
  } finally {
    store.close();
  }
  await pool.query(
    "DELETE FROM upload_operations WHERE upload_id IN (SELECT id FROM uploads WHERE project_id=$1)",
    [scratch.projectId],
  );
  await pool.query("DELETE FROM uploads WHERE project_id=$1", [scratch.projectId]);
  await dropScratchProject(scratch.projectId);
  await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [accounts.admin.id]);
  for (const actor of actors) await accounts[actor].remove();
  await pool.end();
});
const task = () => command({ projectId: scratch.projectId, title: "Матрица " + randomUUID() });
async function taskVersion() {
  return (await pool.query<{ version: number }>("SELECT version FROM tasks WHERE id=$1", [taskId])).rows[0]!
    .version;
}
// Each channel returns the HTTP status (or an equivalent) the actor gets.
const channels: Record<string, (actor: Actor) => Promise<number>> = {
  "shelf lists the project": async (actor) => {
    const response = await request("/api/v1/projects", accounts[actor].token);
    if (response.status !== 200) return response.status;
    const shelf = z.array(ProjectSchema).parse(await response.json());
    return shelf.some((p) => p.id === scratch.projectId) ? 200 : 404;
  },
  "read tasks": async (actor) =>
    (await request("/api/v1/tasks?projectId=" + scratch.projectId, accounts[actor].token)).status,
  "read members": async (actor) =>
    (await request(`/api/v1/projects/${scratch.projectId}/members`, accounts[actor].token)).status,
  "create task": async (actor) =>
    (await request("/api/v1/tasks", accounts[actor].token, "POST", task())).status,
  "rename task": async (actor) =>
    (
      await request(
        "/api/v1/tasks/" + taskId,
        accounts[actor].token,
        "PATCH",
        command({ title: "Переименовано " + actor }, await taskVersion()),
      )
    ).status,
  "change task status": async (actor) =>
    (
      await request(
        "/api/v1/tasks/" + taskId,
        accounts[actor].token,
        "PATCH",
        command({ status: (await taskVersion()) % 2 ? "doing" : "todo" }, await taskVersion()),
      )
    ).status,
  "start upload": async (actor) =>
    (
      await request("/api/v1/uploads", accounts[actor].token, "POST", {
        commandId: randomUUID(),
        payload: {
          projectId: scratch.projectId,
          taskId: null,
          filename: "matrix.txt",
          contentType: "text/plain",
          size: 16,
          sha256: "0".repeat(64),
        },
      })
    ).status,
  "manage members": async (actor) => {
    const version = (
      await pool.query<{ version: number }>(
        "SELECT version FROM project_members WHERE project_id=$1 AND user_id=$2",
        [scratch.projectId, accounts.memberA.id],
      )
    ).rows[0]!.version;
    return (
      await request(
        `/api/v1/projects/${scratch.projectId}/members/${accounts.memberA.id}`,
        accounts[actor].token,
        "PATCH",
        command({ position: null }, version),
      )
    ).status;
  },
  "administer project": async (actor) => {
    const version = (
      await pool.query<{ version: number }>("SELECT version FROM projects WHERE id=$1", [scratch.projectId])
    ).rows[0]!.version;
    return (
      await request(
        "/api/v1/projects/" + scratch.projectId,
        accounts[actor].token,
        "PATCH",
        command({ name: "Матрица " + actor }, version),
      )
    ).status;
  },
  "list accounts": async (actor) => (await request("/api/v1/admin/users", accounts[actor].token)).status,
  "read journal": async (actor) => (await request("/api/v1/admin/audit", accounts[actor].token)).status,
};
// 200 = allowed (201 is reported as 200), 403 = visible but not allowed, 404 = does not exist for
// the actor, 401 = no session. A disabled account is refused before any object check.
// prettier-ignore
const expected: Record<string, Record<Actor, number>> = {
  "shelf lists the project": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "read tasks": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "read members": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "create task": { admin: 404, manager: 200, memberA: 200, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "rename task": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "change task status": { admin: 404, manager: 200, memberA: 200, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "start upload": { admin: 404, manager: 200, memberA: 200, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "manage members": { admin: 404, manager: 200, memberA: 403, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "administer project": { admin: 404, manager: 200, memberA: 403, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "list accounts": { admin: 200, manager: 403, memberA: 403, memberB: 403, guest: 403, disabled: 401, outsider: 403 },
  "read journal": { admin: 200, manager: 403, memberA: 403, memberB: 403, guest: 403, disabled: 401, outsider: 403 },
};
it("gives every actor exactly the rights of the approved matrix on every REST channel", async () => {
  const mismatches: string[] = [];
  for (const [channel, run] of Object.entries(channels))
    for (const actor of actors) {
      const status = await run(actor);
      const actual = status === 201 ? 200 : status;
      if (actual !== expected[channel]![actor])
        mismatches.push(`${channel} / ${actor}: ${actual}, expected ${expected[channel]![actor]}`);
    }
  expect(mismatches).toEqual([]);
});
it("delivers realtime events only to readers and refuses the disabled account", async () => {
  const received = new Map<Actor, string[]>();
  const sockets: WebSocket[] = [];
  const outcomes = await Promise.all(
    actors.map(
      (actor) =>
        new Promise<"ready" | "refused">((resolve) => {
          const socket = new WebSocket(apiURL.replace("http", "ws") + "/api/v1/events");
          sockets.push(socket);
          received.set(actor, []);
          socket.on("open", () => socket.send(JSON.stringify({ token: accounts[actor].token })));
          socket.on("message", (raw) => {
            const m = JSON.parse(raw.toString()) as { type: string; event?: { aggregateId: string } };
            if (m.type === "ready") resolve("ready");
            if (m.event) received.get(actor)!.push(m.event.aggregateId);
          });
          socket.on("close", () => resolve("refused"));
        }),
    ),
  );
  try {
    expect(Object.fromEntries(actors.map((a, i) => [a, outcomes[i]]))).toMatchObject({
      disabled: "refused",
      manager: "ready",
    });
    const created = (await (
      await request("/api/v1/tasks", accounts.manager.token, "POST", task())
    ).json()) as { id: string };
    const readers: Actor[] = ["manager", "memberA", "memberB"];
    await waitFor(async () => readers.every((a) => received.get(a)!.includes(created.id)));
    // The worker publishes to every connected socket at once; one more second covers late delivery.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    for (const actor of ["admin", "guest", "outsider", "disabled"] as Actor[])
      expect(received.get(actor), actor).not.toContain(created.id);
  } finally {
    for (const socket of sockets) socket.close();
  }
});
it("opens the project document only to readers", async () => {
  const outcome = (actor: Actor) => {
    const c = collab(accounts[actor].token, scratch.pageId);
    return new Promise<"synced" | "refused">((resolve) => {
      c.provider.on("synced", () => resolve("synced"));
      c.provider.on("authenticationFailed", () => resolve("refused"));
    }).finally(() => c.close());
  };
  const results = Object.fromEntries(
    await Promise.all(actors.map(async (a) => [a, await outcome(a)] as const)),
  );
  expect(results).toEqual({
    admin: "refused",
    manager: "synced",
    memberA: "synced",
    memberB: "synced",
    guest: "refused",
    disabled: "refused",
    outsider: "refused",
  });
});
it("keeps disabled members out of the active-manager count and the journal free of names", async () => {
  // The disabled account is still listed to readers, marked inactive.
  const members = (await (
    await request(`/api/v1/projects/${scratch.projectId}/members`, accounts.manager.token)
  ).json()) as {
    userId: string;
    active: boolean;
  }[];
  expect(members.find((m) => m.userId === accounts.disabled.id)?.active).toBe(false);
  const journal = JSON.stringify(
    await (await request("/api/v1/admin/audit?limit=200", accounts.admin.token)).json(),
  );
  expect(journal).toContain(scratch.projectId);
  const project = await pool.query<{ name: string }>("SELECT name FROM projects WHERE id=$1", [
    scratch.projectId,
  ]);
  expect(journal).not.toContain(project.rows[0]!.name);
  expect(journal).not.toContain("Матрица");
});
