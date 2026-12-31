import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { MemberSchema, ProjectSchema, z } from "@polka/contracts";
import {
  request,
  token,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  collab,
  durable,
  persisted,
  insertDocumentProbe,
  waitFor,
  withGlobalRole,
  command,
} from "../../helpers.js";
import { scratchAccount } from "../../keycloak-admin.js";
import { commitWhileWaiting } from "./locks.js";
afterAll(() => pool.end());
// F-007: project roles and capabilities from the approved matrix, enforced by API, lists and collab.
const task = (projectId: string, title = "Право " + randomUUID()) => command({ projectId, title });
async function members(jwt: string, projectId: string) {
  return z
    .array(MemberSchema)
    .parse(await (await request(`/api/v1/projects/${projectId}/members`, jwt)).json());
}
async function memberVersion(projectId: string, userId: string) {
  return (
    await pool.query<{ version: number }>(
      "SELECT version FROM project_members WHERE project_id=$1 AND user_id=$2",
      [projectId, userId],
    )
  ).rows[0]!.version;
}
it("enforces explicit denials for a member and hides the project from a guest", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member", { denied: ["create", "change_status"] }],
    [FIXTURES.eve, "guest"],
  ]);
  try {
    const [alice, bob, eve] = await Promise.all([token("alice"), token("bob"), token("eve")]);
    const created = await request("/api/v1/tasks", alice, "POST", task(scratch.projectId));
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    expect((await request("/api/v1/tasks", bob, "POST", task(scratch.projectId))).status).toBe(403);
    expect((await request("/api/v1/tasks?projectId=" + scratch.projectId, bob)).status).toBe(200);
    // Moving through the workflow is denied, renaming is not.
    expect((await request("/api/v1/tasks/" + id, bob, "PATCH", command({ status: "done" }, 1))).status).toBe(
      403,
    );
    const rename = command({ title: "Переименовано участником" }, 1);
    expect((await request("/api/v1/tasks/" + id, bob, "PATCH", rename)).status).toBe(200);
    // A guest gets nothing at project level: no list entry, no tasks, no members.
    const shelf = z.array(ProjectSchema).parse(await (await request("/api/v1/projects", eve)).json());
    expect(shelf.map((p) => p.id)).not.toContain(scratch.projectId);
    expect((await request("/api/v1/tasks?projectId=" + scratch.projectId, eve)).status).toBe(404);
    expect((await request(`/api/v1/projects/${scratch.projectId}/members`, eve)).status).toBe(404);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("lets a reader without edit rights follow a document but never change it", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member", { denied: ["edit_fields"] }],
  ]);
  const alice = collab(await token("alice"), scratch.pageId),
    bob = collab(await token("bob"), scratch.pageId);
  try {
    await waitFor(async () => alice.provider.isSynced && bob.provider.isSynced);
    const visible = "manager-" + randomUUID(),
      forbidden = "reader-" + randomUUID();
    insertDocumentProbe(alice.document, visible);
    await waitFor(async () => bob.document.getXmlFragment("default").toString().includes(visible));
    insertDocumentProbe(bob.document, forbidden);
    await durable(bob.provider);
    await durable(alice.provider);
    expect((await persisted(scratch.pageId)).getXmlFragment("default").toString()).not.toContain(forbidden);
    expect(alice.document.getXmlFragment("default").toString()).not.toContain(forbidden);
  } finally {
    alice.close();
    bob.close();
    await dropScratchProject(scratch.projectId);
  }
});
it("lets managers run membership: roles, rights, positions, and always one active manager", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const [alice, bob] = await Promise.all([token("alice"), token("bob")]);
    const path = (user: string) => `/api/v1/projects/${scratch.projectId}/members/${user}`;
    // A member cannot manage others.
    const byMember = await request(path(FIXTURES.alice), bob, "PATCH", command({ role: "member" }, 1));
    expect(byMember.status).toBe(403);
    // The only active manager can neither step down nor leave.
    expect((await request(path(FIXTURES.alice), alice, "PATCH", command({ role: "member" }, 1))).status).toBe(
      409,
    );
    expect(
      (
        await request(path(FIXTURES.alice) + "/remove", alice, "POST", {
          commandId: randomUUID(),
          expectedVersion: 1,
        })
      ).status,
    ).toBe(409);
    // Rights refine a member only.
    const granted = await request(
      path(FIXTURES.bob),
      alice,
      "PATCH",
      command({ granted: ["invite"], position: "Аналитик" }, 1),
    );
    expect(granted.status).toBe(200);
    expect(MemberSchema.parse(await granted.json())).toMatchObject({
      granted: ["invite"],
      position: "Аналитик",
    });
    expect(
      (await request(path(FIXTURES.alice), alice, "PATCH", command({ granted: ["export"] }, 1))).status,
    ).toBe(400);
    expect((await request(path(FIXTURES.bob), alice, "PATCH", command({ granted: [] }, 1))).status).toBe(409);
    // Once the person has a profile position, the manager cannot override it, only clear the project one.
    await pool.query("UPDATE users SET position='Инженер' WHERE id=$1", [FIXTURES.bob]);
    try {
      const shown = (await members(alice, scratch.projectId)).find((m) => m.userId === FIXTURES.bob)!;
      expect(shown).toMatchObject({ position: "Аналитик", projectPosition: "Аналитик" });
      const version = await memberVersion(scratch.projectId, FIXTURES.bob);
      expect(
        (await request(path(FIXTURES.bob), alice, "PATCH", command({ position: "Тестировщик" }, version)))
          .status,
      ).toBe(409);
      expect(
        (await request(path(FIXTURES.bob), alice, "PATCH", command({ position: null }, version))).status,
      ).toBe(200);
      const cleared = (await members(bob, scratch.projectId)).find((m) => m.userId === FIXTURES.bob)!;
      expect(cleared).toMatchObject({ position: "Инженер", projectPosition: null });
    } finally {
      await pool.query("UPDATE users SET position=NULL WHERE id=$1", [FIXTURES.bob]);
    }
    // A second manager makes stepping down possible; the new manager appoints freely.
    const promote = await request(
      path(FIXTURES.bob),
      alice,
      "PATCH",
      command({ role: "manager" }, await memberVersion(scratch.projectId, FIXTURES.bob)),
    );
    expect(promote.status).toBe(200);
    expect(MemberSchema.parse(await promote.json()).granted).toEqual([]);
    const leave = await request(path(FIXTURES.alice) + "/remove", alice, "POST", {
      commandId: randomUUID(),
      expectedVersion: 1,
    });
    expect(leave.status).toBe(200);
    expect((await request("/api/v1/tasks?projectId=" + scratch.projectId, alice)).status).toBe(404);
    const journal = await pool.query("SELECT action FROM audit_log WHERE object_id=$1 ORDER BY occurred_at", [
      scratch.projectId,
    ]);
    expect(journal.rows.map((r) => r.action)).toEqual([
      "project.member_changed",
      "project.member_changed",
      "project.member_changed",
      "project.member_left",
    ]);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("lets an administrator restore a manager from the members without opening the project", async () => {
  const lead = await scratchAccount();
  await request("/api/v1/me", lead.token);
  const scratch = await scratchProject([
    [lead.id, "manager"],
    [FIXTURES.bob, "member"],
    [FIXTURES.alice, "guest"],
  ]);
  try {
    await withGlobalRole(FIXTURES.eve, "admin", async () => {
      const eve = await token("eve");
      const unmanaged = async () =>
        (
          (await (await request("/api/v1/admin/projects/unmanaged", eve)).json()) as { projectId: string }[]
        ).map((p) => p.projectId);
      expect(await unmanaged()).not.toContain(scratch.projectId);
      // The manager's account is disabled: the project is left without an active manager.
      await pool.query("UPDATE users SET enabled=false WHERE id=$1", [lead.id]);
      expect(await unmanaged()).toContain(scratch.projectId);
      const assign = (userId: string) =>
        request(
          `/api/v1/admin/projects/${scratch.projectId}/manager`,
          eve,
          "POST",
          command({ userId, reason: "Руководитель уволился" }),
        );
      expect((await assign(FIXTURES.eve)).status).toBe(409);
      expect((await assign(FIXTURES.alice)).status).toBe(409);
      expect(
        (
          await request(
            `/api/v1/admin/projects/${scratch.projectId}/manager`,
            await token("bob"),
            "POST",
            command({ userId: FIXTURES.bob, reason: "Сам" }),
          )
        ).status,
      ).toBe(403);
      expect((await assign(FIXTURES.bob)).status).toBe(200);
      expect(await unmanaged()).not.toContain(scratch.projectId);
      // The administrator stays outside the project.
      expect((await request("/api/v1/tasks?projectId=" + scratch.projectId, eve)).status).toBe(404);
      expect((await request(`/api/v1/projects/${scratch.projectId}/members`, eve)).status).toBe(404);
      const entry = await pool.query(
        "SELECT actor_id,target_user_id,reason FROM audit_log WHERE object_id=$1 AND action='project.manager_assigned'",
        [scratch.projectId],
      );
      expect(entry.rows).toEqual([
        { actor_id: FIXTURES.eve, target_user_id: FIXTURES.bob, reason: "Руководитель уволился" },
      ]);
    });
  } finally {
    await dropScratchProject(scratch.projectId);
    await lead.remove();
  }
});
it("refuses a manager assignment by an administrator demoted while it waited", async () => {
  const scratch = await scratchProject([[FIXTURES.bob, "member"]]);
  try {
    await withGlobalRole(FIXTURES.eve, "admin", async () => {
      const eve = await token("eve");
      const assign = await commitWhileWaiting(
        (c) => c.query("UPDATE users SET global_role='user' WHERE id=$1", [FIXTURES.eve]),
        () =>
          request(
            `/api/v1/admin/projects/${scratch.projectId}/manager`,
            eve,
            "POST",
            command({ userId: FIXTURES.bob, reason: "Руководитель уволился" }),
          ),
      );
      expect(assign.status).toBe(403);
      expect((await members(await token("bob"), scratch.projectId))[0]).toMatchObject({ role: "member" });
    });
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
it("replays a membership or project command only to someone who may still run it", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  try {
    const alice = await token("alice");
    const member = `/api/v1/projects/${scratch.projectId}/members/${FIXTURES.bob}`;
    const project = `/api/v1/projects/${scratch.projectId}`;
    const grant = command({ granted: ["invite"] }, 1);
    const rename = command({ name: "Повтор " + randomUUID() }, 1);
    expect((await request(member, alice, "PATCH", grant)).status).toBe(200);
    expect((await request(project, alice, "PATCH", rename)).status).toBe(200);
    // A retry of the same command returns its stored result while the rights last...
    expect((await request(member, alice, "PATCH", grant)).status).toBe(200);
    expect((await request(project, alice, "PATCH", rename)).status).toBe(200);
    // ...and nothing once they are gone.
    await pool.query("UPDATE project_members SET role='member' WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(member, alice, "PATCH", grant)).status).toBe(403);
    expect((await request(project, alice, "PATCH", rename)).status).toBe(403);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.alice,
    ]);
    expect((await request(member, alice, "PATCH", grant)).status).toBe(404);
    expect((await request(project, alice, "PATCH", rename)).status).toBe(404);
  } finally {
    await dropScratchProject(scratch.projectId);
  }
});
