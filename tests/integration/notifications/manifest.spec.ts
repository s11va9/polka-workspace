import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, schemaDrift } from "@polka/db";
import { TaskCardSchema, NotificationPreferenceSchema } from "@polka/contracts";
import {
  notifications,
  notificationPreferences,
  notificationMutes,
  notificationDeliveries,
  notificationReminderReceipts,
} from "../../../apps/api/src/modules/notifications/infrastructure/schema.js";
import { scratchProject, dropScratchProject, token, request, command, FIXTURES } from "../../helpers.js";
afterAll(() => pool.end());
test.each([
  notifications,
  notificationPreferences,
  notificationMutes,
  notificationDeliveries,
  notificationReminderReceipts,
])("F021 SQL/declared table have no drift (%#)", async (table) => {
  expect(await schemaDrift(table, pool)).toEqual([]);
});
test("notification SQL prevents duplicate effect/channel, ambiguous SMTP lease states and cross-project references", async () => {
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, pool),
    jwt = await token(),
    id = randomUUID();
  try {
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: p.projectId, title: "Проверка уведомлений" }),
        )
      ).json(),
    );
    const values = [id, FIXTURES.alice, p.projectId, task.id];
    const insert =
      "INSERT INTO notifications(id,user_id,project_id,task_id,kind,effect_key) VALUES($1,$2,$3,$4,'reminder','due:probe')";
    await pool.query(insert, values);
    await expect(pool.query(insert, [randomUUID(), ...values.slice(1)])).rejects.toMatchObject({
      code: "23505",
    });
    await expect(
      pool.query(insert, [randomUUID(), FIXTURES.bob, FIXTURES.project, task.id]),
    ).rejects.toMatchObject({ code: "23503" });
    const delivery = randomUUID();
    await pool.query(
      "INSERT INTO notification_deliveries(id,notification_id,channel) VALUES($1,$2,'email')",
      [delivery, id],
    );
    await expect(
      pool.query("INSERT INTO notification_deliveries(id,notification_id,channel) VALUES($1,$2,'email')", [
        randomUUID(),
        id,
      ]),
    ).rejects.toMatchObject({ code: "23505" });
    await expect(
      pool.query("UPDATE notification_deliveries SET state='sending' WHERE id=$1", [delivery]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      pool.query("UPDATE notification_deliveries SET state='sent' WHERE id=$1", [delivery]),
    ).rejects.toMatchObject({ code: "23514" });
    await pool.query("UPDATE notification_deliveries SET state='uncertain' WHERE id=$1", [delivery]);
    expect(
      (await pool.query("SELECT state FROM notification_deliveries WHERE id=$1", [delivery])).rows[0].state,
    ).toBe("uncertain");
    await pool.query(
      "INSERT INTO notification_mutes(id,user_id,project_id,task_id,muted) VALUES($1,$2,$3,NULL,true)",
      [randomUUID(), FIXTURES.alice, p.projectId],
    );
    await expect(
      pool.query(
        "INSERT INTO notification_mutes(id,user_id,project_id,task_id,muted) VALUES($1,$2,$3,NULL,false)",
        [randomUUID(), FIXTURES.alice, p.projectId],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    expect(
      NotificationPreferenceSchema.safeParse({
        timezone: "no/such-zone",
        channels: {
          mention: { inApp: true, email: true },
          task_change: { inApp: true, email: false },
          reminder: { inApp: true, email: false },
        },
        version: 1,
      }).success,
    ).toBe(false);
  } finally {
    await pool.query("DELETE FROM notifications WHERE project_id=$1", [p.projectId]);
    await pool.query("DELETE FROM notification_mutes WHERE project_id=$1", [p.projectId]);
    await dropScratchProject(p.projectId, pool);
  }
});
