import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { test, expect, afterAll, vi } from "vitest";
import { pool } from "@polka/db";
import { EventSchema, TaskCardSchema } from "@polka/contracts";
import { consumeNotificationEvent, defaultNotificationPreference } from "@polka/notification-delivery";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());

test("1200 watchers: bounded SQL, current eligibility, atomic second-chunk fault and replay", async () => {
  const project = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool);
  const users = Array.from({ length: 1200 }, (_, i) => ({
    id: randomUUID(),
    enabled: i < 1000 || i >= 1050,
  }));
  try {
    await pool.query(
      `INSERT INTO users(id,organization_id,name,enabled)
 SELECT id,$2,'Synthetic fanout',enabled FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,enabled boolean)`,
      [JSON.stringify(users), FIXTURES.organization],
    );
    await pool.query(
      `INSERT INTO project_members(project_id,user_id,role)
 SELECT $2,id,'member' FROM unnest($1::uuid[]) id`,
      [users.filter((_, i) => i < 1050 || i >= 1100).map((u) => u.id), project.projectId],
    );
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          await token(),
          "POST",
          command({ projectId: project.projectId, title: "Synthetic fanout" }),
        )
      ).json(),
    );
    await pool.query(
      "INSERT INTO task_followers(task_id,user_id) SELECT $2,id FROM unnest($1::uuid[]) id ON CONFLICT DO NOTHING",
      [[...users.map((u) => u.id), FIXTURES.alice], task.id],
    );
    await pool.query(
      `INSERT INTO notification_mutes(id,user_id,project_id,task_id,muted)
 SELECT gen_random_uuid(),id,$2,NULL,true FROM unnest($1::uuid[]) id`,
      [users.slice(1100, 1150).map((u) => u.id), project.projectId],
    );
    await pool.query(
      `INSERT INTO notification_preferences(user_id,channels)
 SELECT id,$2::jsonb FROM unnest($1::uuid[]) id`,
      [
        users.slice(1150).map((u) => u.id),
        JSON.stringify({
          ...defaultNotificationPreference.channels,
          task_change: { inApp: false, email: false },
        }),
      ],
    );
    await pool.query(
      `INSERT INTO notification_preferences(user_id,channels)
 SELECT id,$2::jsonb FROM unnest($1::uuid[]) id`,
      [
        users.slice(0, 50).map((u) => u.id),
        JSON.stringify({
          ...defaultNotificationPreference.channels,
          task_change: { inApp: true, email: true },
        }),
      ],
    );
    const event = EventSchema.parse(
      (
        await pool.query(
          "SELECT event FROM outbox_events WHERE event->>'eventType'='task.created' AND event->'payload'->>'taskId'=$1",
          [task.id],
        )
      ).rows[0].event,
    );
    const c = await pool.connect(),
      query = vi.spyOn(c, "query"),
      connect = vi.spyOn(pool, "connect").mockImplementationOnce(() => Promise.resolve(c));
    const start = performance.now();
    try {
      await consumeNotificationEvent(event);
    } finally {
      connect.mockRestore();
    }
    const count = query.mock.calls.length,
      elapsed = Math.round(performance.now() - start);
    query.mockRestore();
    expect(count).toBeLessThanOrEqual(25);
    console.info(
      JSON.stringify({
        experiment: "F021 synthetic fanout",
        watchers: 1200,
        expectedRecipients: 1000,
        sqlStatements: count,
        elapsedMs: elapsed,
      }),
    );
    await Promise.all([consumeNotificationEvent(event), consumeNotificationEvent(event)]);
    const summary = async () =>
      (
        await pool.query(
          `SELECT
 (SELECT count(*)::int FROM notifications WHERE task_id=$1) AS notifications,
 (SELECT count(*)::int FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.task_id=$1 AND d.channel='in_app') AS in_app,
 (SELECT count(*)::int FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.task_id=$1 AND d.channel='email') AS email,
 (SELECT count(*)::int FROM audit_log a JOIN notifications n ON n.id=a.correlation_id WHERE n.task_id=$1 AND a.action='notification.created') AS audit,
 (SELECT count(*)::int FROM outbox_events e JOIN notifications n ON n.id=(e.event->>'aggregateId')::uuid WHERE n.task_id=$1 AND e.event->>'eventType'='notification.changed') AS hints`,
          [task.id],
        )
      ).rows[0];
    // Cast the JSON field only after filtering its event type: older heterogeneous payloads exist.
    expect(await summary()).toEqual({
      notifications: 1000,
      in_app: 1000,
      email: 50,
      audit: 1000,
      hints: 1000,
    });
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM notifications WHERE task_id=$1 AND user_id=ANY($2::uuid[])",
          [task.id, [FIXTURES.alice, ...users.slice(1000).map((u) => u.id)]],
        )
      ).rows[0].n,
    ).toBe(0);

    const next = EventSchema.parse({ ...event, eventId: randomUUID() });
    await pool.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
      next.eventId,
      next.scopeId,
      JSON.stringify(next),
    ]);
    const failed = await pool.connect(),
      original = failed.query.bind(failed);
    let auditWrites = 0;
    const fault = vi.spyOn(failed, "query").mockImplementation(((...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes("INSERT INTO audit_log") && ++auditWrites === 2)
        throw new Error("injected second-chunk audit failure");
      return Reflect.apply(original, undefined, args);
    }) as typeof failed.query);
    const once = vi.spyOn(pool, "connect").mockImplementationOnce(() => Promise.resolve(failed));
    try {
      await expect(consumeNotificationEvent(next)).rejects.toThrow("second-chunk");
    } finally {
      once.mockRestore();
      fault.mockRestore();
    }
    expect(auditWrites).toBe(2);
    expect(
      (
        await pool.query("SELECT 1 FROM event_effects WHERE consumer='notifications' AND event_id=$1", [
          next.eventId,
        ])
      ).rowCount,
    ).toBe(0);
    expect(await summary()).toEqual({
      notifications: 1000,
      in_app: 1000,
      email: 50,
      audit: 1000,
      hints: 1000,
    });
    await Promise.all([consumeNotificationEvent(next), consumeNotificationEvent(next)]);
    expect(await summary()).toEqual({
      notifications: 2000,
      in_app: 2000,
      email: 100,
      audit: 2000,
      hints: 2000,
    });
  } finally {
    vi.restoreAllMocks();
    await dropScratchProject(project.projectId, pool);
    await pool.query("DELETE FROM notification_preferences WHERE user_id=ANY($1::uuid[])", [
      users.map((u) => u.id),
    ]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [users.map((u) => u.id)]);
  }
});
