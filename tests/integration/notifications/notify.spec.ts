import { createServer } from "node:net";
import { test, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  EventSchema,
  TaskCardSchema,
  ChatResultSchema,
  NotificationPageSchema,
  NotificationPreferenceSchema,
} from "@polka/contracts";
import {
  consumeNotificationEvent,
  deliverNotification,
  sweepReminders,
  NotificationTransportError,
  type NotificationMail,
} from "@polka/notification-delivery";
import { notificationMailSender } from "../../../apps/worker/src/mail.js";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
import { waitForMail } from "../../mail.js";
afterAll(() => pool.end());
const inbox = async (jwt: string, cursor?: string) =>
  NotificationPageSchema.parse(
    await (await request("/api/v1/me/notifications" + (cursor ? "?cursor=" + cursor : ""), jwt)).json(),
  );
async function fixture() {
  const project = await scratchProject(
    [
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ],
    undefined,
    pool,
  );
  const alice = await token(),
    bob = await token("bob");
  const task = TaskCardSchema.parse(
    await (
      await request(
        "/api/v1/tasks",
        alice,
        "POST",
        command({ projectId: project.projectId, title: "Закрытый текст задачи" }),
      )
    ).json(),
  );
  return { ...project, alice, bob, task };
}
async function deliverFor(
  f: Awaited<ReturnType<typeof fixture>>,
  send: Parameters<typeof deliverNotification>[0],
  origin: string,
  after?: () => Promise<void>,
) {
  const id = (
    await pool.query("SELECT id FROM notifications WHERE task_id=$1 ORDER BY created_at DESC LIMIT 1", [
      f.task.id,
    ])
  ).rows[0].id as string;
  return deliverNotification(send, origin, after, id);
}
async function mention(f: Awaited<ReturnType<typeof fixture>>, mentions = [FIXTURES.bob] as string[]) {
  const message = ChatResultSchema.parse(
    await (
      await request(
        `/api/v1/tasks/${f.task.id}/chat`,
        f.alice,
        "POST",
        command({
          action: "send",
          clientMessageId: randomUUID(),
          text: "Закрытый текст обсуждения",
          mentions,
          replyTo: null,
        }),
      )
    ).json(),
  );
  const event = EventSchema.parse(
    (
      await pool.query(
        "SELECT event FROM outbox_events WHERE event->>'eventType'='message.created' AND event->'payload'->>'messageId'=$1",
        [message.id],
      )
    ).rows[0].event,
  );
  await Promise.all([consumeNotificationEvent(event), consumeNotificationEvent(event)]);
  return { message, event };
}
test("mention replay and edits create one effect; inbox/read/count/cursor use current source ACL", async () => {
  const f = await fixture();
  try {
    const { message } = await mention(f);
    let page = await inbox(f.bob);
    const item = page.notifications.find((n) => n.task.id === f.task.id)!;
    expect(item.kind).toBe("mention");
    expect(page.unread).toBeGreaterThan(0);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM notifications WHERE task_id=$1", [f.task.id])).rows[0]
        .n,
    ).toBe(1);
    const changed = ChatResultSchema.parse(
      await (
        await request(
          `/api/v1/tasks/${f.task.id}/chat`,
          f.alice,
          "POST",
          command(
            { action: "edit", messageId: message.id, text: "Исправленный текст", mentions: [FIXTURES.bob] },
            message.version,
          ),
        )
      ).json(),
    );
    const edit = EventSchema.parse(
      (
        await pool.query(
          "SELECT event FROM outbox_events WHERE event->>'eventType'='message.edited' AND event->'payload'->>'messageId'=$1",
          [changed.id],
        )
      ).rows[0].event,
    );
    expect("addedMentions" in edit.payload && edit.payload.addedMentions).toEqual([]);
    await consumeNotificationEvent(edit);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM notifications WHERE task_id=$1", [f.task.id])).rows[0]
        .n,
    ).toBe(1);
    const read = { commandId: randomUUID(), expectedVersion: item.version },
      path = `/api/v1/me/notifications/${item.id}/read`;
    const result = await (await request(path, f.bob, "POST", read)).json();
    expect(await (await request(path, f.bob, "POST", read)).json()).toEqual(result);
    expect((await request(path, f.bob, "POST", { ...read, commandId: randomUUID() })).status).toBe(409);
    page = await inbox(f.bob);
    expect(page.notifications.find((n) => n.id === item.id)?.readAt).not.toBeNull();
    const eve = await token("eve");
    expect((await request(path, eve, "POST", read)).status).toBe(404);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    expect((await inbox(f.bob)).notifications.some((n) => n.id === item.id)).toBe(false);
    expect((await request("/api/v1/me/notifications?cursor=" + item.id, f.bob)).status).toBe(404);
    expect((await request(path, f.bob, "POST", read)).status).toBe(404);
    let sends = 0;
    const outcome = await deliverFor(
      f,
      async () => {
        sends++;
      },
      "https://polka.test",
    );
    expect(outcome).toBe("skipped");
    expect(sends).toBe(0);
    expect(
      (
        await pool.query(
          "SELECT state FROM notification_deliveries WHERE notification_id=$1 AND channel='email'",
          [item.id],
        )
      ).rows[0].state,
    ).toBe("cancelled");
  } finally {
    await dropScratchProject(f.projectId, pool);
  }
});
test("notification cursors preserve microsecond ties across three pages", async () => {
  const fixtureData = await fixture();
  try {
    const inserted = await pool.query<{ notification_id: string }>(
      `WITH batch AS (
        INSERT INTO notifications(id,user_id,project_id,task_id,kind,effect_key,created_at)
        SELECT gen_random_uuid(),$1,$2,$3,'reminder',gen_random_uuid()::text,
               date_trunc('second',now())+interval '1 day 123456 microseconds'
        FROM generate_series(1,101) RETURNING id
      )
      INSERT INTO notification_deliveries(id,notification_id,channel,state,sent_at)
      SELECT gen_random_uuid(),id,'in_app','sent',now() FROM batch RETURNING notification_id`,
      [FIXTURES.bob, fixtureData.projectId, fixtureData.task.id],
    );
    const first = await inbox(fixtureData.bob);
    const second = await inbox(fixtureData.bob, first.nextCursor!);
    const last = await inbox(fixtureData.bob, second.nextCursor!);
    const seen = [first, second, last].flatMap((page) => page.notifications.map((item) => item.id));
    expect(seen.slice(0, 101).sort()).toEqual(inserted.rows.map((row) => row.notification_id).sort());
  } finally {
    await dropScratchProject(fixtureData.projectId, pool);
  }
});

test("preferences and project/task mute are versioned, idempotent and affect future effects", async () => {
  const f = await fixture(),
    prefPath = "/api/v1/me/notifications/preferences";
  const before = (await pool.query("SELECT * FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]))
    .rows[0];
  try {
    const pref = NotificationPreferenceSchema.parse(await (await request(prefPath, f.bob)).json());
    const intent = command(
      {
        timezone: "Asia/Bangkok",
        channels: { ...pref.channels, mention: { inApp: true, email: false } },
      },
      pref.version,
    );
    const saved = await (await request(prefPath, f.bob, "POST", intent)).json();
    expect(await (await request(prefPath, f.bob, "POST", intent)).json()).toEqual(saved);
    expect((await request(prefPath, f.bob, "POST", { ...intent, commandId: randomUUID() })).status).toBe(409);
    expect(
      (
        await request(prefPath, f.bob, "POST", {
          ...intent,
          payload: { ...intent.payload, timezone: "Invalid/Zone" },
        })
      ).status,
    ).toBe(400);
    const mute = command({ projectId: f.projectId, taskId: f.task.id, muted: true }, 1);
    const muted = await (await request("/api/v1/me/notifications/mutes", f.bob, "POST", mute)).json();
    expect(await (await request("/api/v1/me/notifications/mutes", f.bob, "POST", mute)).json()).toEqual(
      muted,
    );
    await mention(f);
    expect((await pool.query("SELECT 1 FROM notifications WHERE task_id=$1", [f.task.id])).rowCount).toBe(0);
    expect((await request("/api/v1/me/notifications/mutes", await token("eve"), "POST", mute)).status).toBe(
      404,
    );
    await request(
      "/api/v1/me/notifications/mutes",
      f.bob,
      "POST",
      command({ ...mute.payload, muted: false }, muted.version),
    );
    await mention(f);
    expect((await inbox(f.bob)).notifications.some((n) => n.task.id === f.task.id)).toBe(true);
    expect(
      (
        await pool.query(
          "SELECT 1 FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.task_id=$1 AND d.channel='email'",
          [f.task.id],
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    await pool.query("DELETE FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]);
    if (before)
      await pool.query(
        "INSERT INTO notification_preferences(user_id,timezone,channels,version,updated_at) VALUES($1,$2,$3,$4,$5)",
        [before.user_id, before.timezone, before.channels, before.version, before.updated_at],
      );
    await dropScratchProject(f.projectId, pool);
  }
});
test.each([
  ["en", "New notification in Polka", "Sign in"],
  ["ru", "Новое уведомление в Полке", "Войдите"],
  ["zh-CN", "波尔卡有新通知", "登录"],
] as const)(
  "actual %s Mailpit delivery is generic; a lost SQL acknowledgement remains uncertain and cannot resend",
  async (language, subject, action) => {
    const f = await fixture(),
      to = `notifications-${randomUUID()}@polka.test`;
    const before = (
      await pool.query("SELECT interface_language,browser_language FROM users WHERE id=$1", [FIXTURES.bob])
    ).rows[0];
    try {
      await mention(f);
      // Delivery resolves the recipient again, even if the preference changed after the event.
      await pool.query("UPDATE users SET interface_language=$2,browser_language='ru' WHERE id=$1", [
        FIXTURES.bob,
        language === "ru" ? "auto" : language,
      ]);
      const send = notificationMailSender({
        SMTP_HOST: "mail",
        SMTP_PORT: "1025",
        SMTP_FROM: "ПОЛКА <polka@polka.test>",
      })!;
      let count = 0;
      const deliver = async (mail: NotificationMail) => {
        count++;
        expect(mail.to).toBe("bob@polka.test");
        await send({ ...mail, to });
      };
      await expect(
        deliverFor(f, deliver, "https://polka.test/?task=secret", async () => {
          throw new Error("injected SQL acknowledgement loss");
        }),
      ).rejects.toThrow("injected SQL");
      const mail = await waitForMail(to);
      expect(mail.subject).toBe(subject);
      expect(mail.text).toContain(action);
      expect(mail.text).toContain("https://polka.test/");
      expect(mail.text).not.toContain(f.task.id);
      expect(mail.text).not.toContain(f.projectId);
      expect(mail.text).not.toContain("Закрытый");
      expect(mail.text).not.toContain("secret");
      await pool.query(
        "UPDATE notification_deliveries SET lease_until=now()-interval '1 second' WHERE notification_id IN(SELECT id FROM notifications WHERE task_id=$1) AND state='sending'",
        [f.task.id],
      );
      expect(await deliverFor(f, deliver, "https://polka.test")).toBe("idle");
      expect(count).toBe(1);
      expect(
        (
          await pool.query(
            "SELECT state FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.task_id=$1 AND d.channel='email'",
            [f.task.id],
          )
        ).rows[0].state,
      ).toBe("uncertain");
      const found = (await (
        await fetch(
          (process.env.MAIL_API_URL ?? "http://mail:8025") +
            "/api/v1/search?query=" +
            encodeURIComponent("to:" + to),
        )
      ).json()) as { messages: unknown[] };
      expect(found.messages).toHaveLength(1);
    } finally {
      await pool.query("UPDATE users SET interface_language=$2,browser_language=$3 WHERE id=$1", [
        FIXTURES.bob,
        before.interface_language,
        before.browser_language,
      ]);
      await dropScratchProject(f.projectId, pool);
    }
  },
);
test("proven pre-acceptance failure retries the same delivery; reminder key follows recipient local calendar day", async () => {
  const f = await fixture();
  const before = (await pool.query("SELECT * FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]))
    .rows[0];
  try {
    await mention(f);
    expect(
      await deliverFor(
        f,
        async () => {
          throw new NotificationTransportError(true);
        },
        "https://polka.test",
      ),
    ).toBe("retry");
    const delivery = (
      await pool.query(
        "SELECT d.id,d.state,d.attempts FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.task_id=$1 AND d.channel='email'",
        [f.task.id],
      )
    ).rows[0];
    expect(delivery.state).toBe("pending");
    expect(delivery.attempts).toBe(1);
    await pool.query("UPDATE notification_deliveries SET retry_at=NULL WHERE id=$1", [delivery.id]);
    let msg = "";
    expect(
      await deliverFor(
        f,
        async (mail) => {
          msg = mail.messageId;
        },
        "https://polka.test",
      ),
    ).toBe("sent");
    expect(msg).toContain(delivery.id);
    await pool.query("INSERT INTO task_assignees(task_id,user_id) VALUES($1,$2)", [f.task.id, FIXTURES.bob]);
    await pool.query("UPDATE tasks SET due_date='2026-10-10' WHERE id=$1", [f.task.id]);
    const prefs = NotificationPreferenceSchema.parse(
      await (await request("/api/v1/me/notifications/preferences", f.bob)).json(),
    );
    await request(
      "/api/v1/me/notifications/preferences",
      f.bob,
      "POST",
      command({ ...prefs, version: undefined, timezone: "Asia/Bangkok" }, prefs.version),
    );
    await sweepReminders(new Date("2026-10-09T18:00:00Z"));
    await sweepReminders(new Date("2026-10-09T18:01:00Z"));
    const reminders = (
      await pool.query("SELECT effect_key FROM notifications WHERE task_id=$1 AND kind='reminder'", [
        f.task.id,
      ])
    ).rows;
    expect(reminders).toHaveLength(1);
    expect(reminders[0].effect_key).toBe(`due:${f.task.id}:2026-10-10:2026-10-10`);
  } finally {
    await pool.query("DELETE FROM notification_preferences WHERE user_id=$1", [FIXTURES.bob]);
    if (before)
      await pool.query(
        "INSERT INTO notification_preferences(user_id,timezone,channels,version,updated_at) VALUES($1,$2,$3,$4,$5)",
        [before.user_id, before.timezone, before.channels, before.version, before.updated_at],
      );
    await dropScratchProject(f.projectId, pool);
  }
});

test("SMTP socket closes after DATA: CONN/ECONNECTION is ambiguous and must not be retried automatically", async () => {
  let received = false;
  const server = createServer((socket) => {
    socket.write("220 polka-test ESMTP\r\n");
    let data = "",
      body = false;
    socket.on("data", (bytes) => {
      data += bytes.toString();
      if (body) {
        if (data.includes("\r\n.\r\n")) {
          received = true;
          socket.destroy();
        }
        return;
      }
      let at;
      while ((at = data.indexOf("\r\n")) >= 0) {
        const line = data.slice(0, at);
        data = data.slice(at + 2);
        if (line === "DATA") {
          socket.write("354 send data\r\n");
          body = true;
          break;
        }
        socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address() as { port: number };
    const send = notificationMailSender({ SMTP_HOST: "127.0.0.1", SMTP_PORT: String(address.port) })!;
    await expect(
      send({
        to: "receiver@polka.test",
        subject: "SMTP boundary",
        text: "Synthetic content",
        messageId: "<boundary@polka.test>",
      }),
    ).rejects.toMatchObject({ beforeAcceptance: false });
    expect(received).toBe(true);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
