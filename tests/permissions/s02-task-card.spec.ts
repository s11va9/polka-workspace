import { it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { TaskCardSchema, FieldDefinitionSchema } from "@polka/contracts";
import { request, scratchProject, dropScratchProject, command } from "../helpers.js";
import { scratchAccount } from "../keycloak-admin.js";
// F-009 task card and F-011 field channels against the S01 fixture matrix (docs/architecture/permissions.md):
// administrator, manager, two members (one without status changes), guest, disabled member, outsider.
type Actor = "admin" | "manager" | "memberA" | "memberB" | "guest" | "disabled" | "outsider";
const actors: Actor[] = ["admin", "manager", "memberA", "memberB", "guest", "disabled", "outsider"];
const accounts = {} as Record<Actor, Awaited<ReturnType<typeof scratchAccount>>>;
let projectId = "";
let task = { id: "", key: "" };
let fieldId = "";
beforeAll(async () => {
  for (const actor of actors) {
    accounts[actor] = await scratchAccount({ firstName: "Карточка", lastName: actor });
    await request("/api/v1/me", accounts[actor].token);
  }
  await pool.query("UPDATE users SET global_role='admin' WHERE id=$1", [accounts.admin.id]);
  ({ projectId } = await scratchProject([
    [accounts.manager.id, "manager"],
    [accounts.memberA.id, "member"],
    [accounts.memberB.id, "member", { denied: ["create", "change_status", "attach"] }],
    [accounts.guest.id, "guest"],
    [accounts.disabled.id, "member"],
  ]));
  const created = await request(
    "/api/v1/tasks",
    accounts.manager.token,
    "POST",
    command({ projectId, title: "Матрица карточки" }),
  );
  task = TaskCardSchema.parse(await created.json());
  // F-011: a project field for the value channel.
  const field = await request(
    `/api/v1/projects/${projectId}/fields`,
    accounts.manager.token,
    "POST",
    command({ name: "Сумма", type: "number" }),
  );
  fieldId = FieldDefinitionSchema.parse(await field.json()).id;
  await pool.query("UPDATE users SET enabled=false WHERE id=$1", [accounts.disabled.id]);
}, 60000);
afterAll(async () => {
  await dropScratchProject(projectId);
  await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [accounts.admin.id]);
  for (const actor of actors) await accounts[actor].remove();
  await pool.end();
});
const version = async () =>
  (await pool.query<{ version: number }>("SELECT version FROM tasks WHERE id=$1", [task.id])).rows[0]!
    .version;
const patch = async (actor: Actor, payload: object) =>
  (
    await request(
      "/api/v1/tasks/" + task.id,
      accounts[actor].token,
      "PATCH",
      command(payload, await version()),
    )
  ).status;
const follow = async (actor: Actor, userId: string) =>
  (
    await request(
      `/api/v1/tasks/${task.id}/followers`,
      accounts[actor].token,
      "POST",
      command({ userId, following: true }),
    )
  ).status;
const channels: Record<string, (actor: Actor) => Promise<number>> = {
  "open card by UUID": async (actor) =>
    (await request("/api/v1/tasks/" + task.id, accounts[actor].token)).status,
  "open card by key": async (actor) =>
    (await request("/api/v1/tasks/" + task.key, accounts[actor].token)).status,
  "edit description": async (actor) =>
    patch(actor, {
      description: {
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: actor }] }],
      },
    }),
  "set due date and priority": async (actor) => patch(actor, { dueDate: "2026-11-02", priority: "high" }),
  "assign a member": async (actor) => patch(actor, { assigneeIds: [accounts.memberA.id] }),
  "move through the workflow": async (actor) =>
    patch(actor, { status: (await version()) % 2 ? "doing" : "todo" }),
  "follow the task": async (actor) => follow(actor, accounts[actor].id),
  "make someone else follow": async (actor) => follow(actor, accounts.memberA.id),
  "set a custom field value": async (actor) =>
    patch(actor, { fields: { [fieldId]: (await version()) * 10 } }),
  "list project fields": async (actor) =>
    (await request(`/api/v1/projects/${projectId}/fields`, accounts[actor].token)).status,
  "define a project field": async (actor) =>
    (
      await request(
        `/api/v1/projects/${projectId}/fields`,
        accounts[actor].token,
        "POST",
        command({ name: "Поле " + randomUUID().slice(0, 8), type: "text" }),
      )
    ).status,
  "create with an assignee": async (actor) =>
    (
      await request(
        "/api/v1/tasks",
        accounts[actor].token,
        "POST",
        command({ projectId, title: "Матрица " + randomUUID(), assigneeIds: [accounts.memberA.id] }),
      )
    ).status,
};
// 200 = allowed (201 is reported as 200), 403 = visible but not allowed, 404 = does not exist for
// the actor, 401 = no session.
// prettier-ignore
const expected: Record<string, Record<Actor, number>> = {
  "open card by UUID": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "open card by key": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "edit description": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "set due date and priority": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "assign a member": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "move through the workflow": { admin: 404, manager: 200, memberA: 200, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
  "follow the task": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "make someone else follow": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "set a custom field value": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "list project fields": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "define a project field": { admin: 404, manager: 200, memberA: 200, memberB: 200, guest: 404, disabled: 401, outsider: 404 },
  "create with an assignee": { admin: 404, manager: 200, memberA: 200, memberB: 403, guest: 404, disabled: 401, outsider: 404 },
};
it("gives every actor exactly the matrix rights on every task card channel", async () => {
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
