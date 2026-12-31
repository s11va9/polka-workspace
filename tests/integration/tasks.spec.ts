import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, create, waitFor, FIXTURES, profile } from "../helpers.js";
let alice = "",
  bob = "",
  eve = "";
beforeAll(async () => {
  [alice, bob, eve] = await Promise.all([token("alice"), token("bob"), token("eve")]);
});
afterAll(async () => {
  await pool.end();
});
describe("real PostgreSQL + Keycloak command scenario", () => {
  it("requires a valid JWT and resolves the configured user", async () => {
    expect((await request("/api/v1/me", "invalid")).status).toBe(401);
    expect((await profile(alice)).id).toBe(FIXTURES.alice);
  });
  it("filters projects and denies inaccessible task lists", async () => {
    const projects = (await (await request("/api/v1/projects", eve)).json()) as { id: string }[];
    expect(projects.map((p) => p.id)).toEqual([FIXTURES.privateProject]);
    expect((await request("/api/v1/tasks?projectId=" + FIXTURES.project, eve)).status).toBe(404);
  });
  it("rejects malformed commands before writing", async () => {
    const body = { commandId: randomUUID(), payload: { projectId: FIXTURES.project, title: "  " } };
    expect((await request("/api/v1/tasks", alice, "POST", body)).status).toBe(400);
  });
  it("deduplicates simultaneous retried create commands in one transaction", async () => {
    const body = {
      commandId: randomUUID(),
      payload: { projectId: FIXTURES.project, title: "Идемпотентная команда" },
    };
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => request("/api/v1/tasks", alice, "POST", body)),
    );
    expect(responses.every((r) => r.status === 201)).toBe(true);
    const tasks = await Promise.all(responses.map(async (r) => TaskCardSchema.parse(await r.json())));
    expect(new Set(tasks.map((t) => t.id)).size).toBe(1);
    const id = tasks[0]!.id;
    expect(
      (await pool.query("SELECT count(*)::int n FROM audit_events WHERE aggregate_id=$1", [id])).rows[0].n,
    ).toBe(1);
    expect(
      (await pool.query("SELECT count(*)::int n FROM outbox_events WHERE event->>'aggregateId'=$1", [id]))
        .rows[0].n,
    ).toBe(1);
    expect(
      (
        await request("/api/v1/tasks", alice, "POST", {
          ...body,
          payload: { ...body.payload, title: "Другая команда" },
        })
      ).status,
    ).toBe(409);
  });
  it("allows exactly one of two competing task updates", async () => {
    const task = await create(alice);
    const updates = await Promise.all(
      [alice, bob].map((jwt, i) =>
        request("/api/v1/tasks/" + task.id, jwt, "PATCH", {
          commandId: randomUUID(),
          expectedVersion: 1,
          payload: { title: "Конкурент " + i },
        }),
      ),
    );
    expect(updates.map((r) => r.status).sort()).toEqual([200, 409]);
    const stored = await pool.query("SELECT version FROM tasks WHERE id=$1", [task.id]);
    expect(stored.rows[0].version).toBe(2);
  });
  it("replays an update and denies an actor outside its project", async () => {
    const task = await create(alice);
    const body = { commandId: randomUUID(), expectedVersion: 1, payload: { status: "done" } };
    const first = await request("/api/v1/tasks/" + task.id, bob, "PATCH", body);
    const second = await request("/api/v1/tasks/" + task.id, bob, "PATCH", body);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual(await second.json());
    expect((await request("/api/v1/tasks/" + task.id, eve, "PATCH", body)).status).toBe(404);
  });
  it("rolls back task, idempotency and event when an audit write fails", async () => {
    const title = "rollback-" + randomUUID();
    const commandId = randomUUID();
    // Controlled fault injection is scoped to this exact synthetic title and removed in finally.
    await pool.query(
      `CREATE FUNCTION polka_test_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.after_data->>'title' = '${title}' THEN RAISE EXCEPTION 'test audit fault'; END IF; RETURN NEW; END $$; CREATE TRIGGER polka_test_audit BEFORE INSERT ON audit_events FOR EACH ROW EXECUTE FUNCTION polka_test_reject_audit();`,
    );
    try {
      const response = await request("/api/v1/tasks", alice, "POST", {
        commandId,
        payload: { projectId: FIXTURES.project, title },
      });
      expect(response.status).toBe(500);
      expect((await pool.query("SELECT count(*)::int n FROM tasks WHERE title=$1", [title])).rows[0].n).toBe(
        0,
      );
      expect(
        (await pool.query("SELECT count(*)::int n FROM idempotency_records WHERE command_id=$1", [commandId]))
          .rows[0].n,
      ).toBe(0);
      expect(
        (
          await pool.query("SELECT count(*)::int n FROM outbox_events WHERE event->>'causationId'=$1", [
            commandId,
          ])
        ).rows[0].n,
      ).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER polka_test_audit ON audit_events; DROP FUNCTION polka_test_reject_audit()",
      );
    }
  });
  it("dispatches a persisted event to an idempotent real queue consumer", async () => {
    const task = await create(alice);
    await waitFor(
      async () =>
        Number(
          (
            await pool.query(
              "SELECT count(*)::int n FROM event_effects e JOIN outbox_events o ON e.event_id=o.id WHERE o.event->>'aggregateId'=$1 AND e.consumer='prototype'",
              [task.id],
            )
          ).rows[0].n,
        ) === 1,
    );
  });
});
