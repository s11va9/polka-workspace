import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import {
  EventSchema,
  NotificationPreferenceSchema,
  type DomainEvent,
  type NotificationPreference,
  type LanguagePreference,
  type Language,
} from "@polka/contracts";
import { memberAccess, journal, journalMany, deliveryLanguage } from "@polka/identity-port";
import { SYSTEM_ACTOR } from "@polka/kernel";
import {
  notificationSource,
  notificationWatchers,
  currentMentionIds,
  notificationSourcesSQL,
} from "@polka/task-source";
export const defaultNotificationPreference: NotificationPreference = {
  timezone: "UTC",
  version: 1,
  channels: {
    mention: { inApp: true, email: true },
    task_change: { inApp: true, email: false },
    reminder: { inApp: true, email: false },
  },
};
export async function notificationPreference(c: PoolClient, userId: string) {
  const r = (
    await c.query<{ timezone: string; channels: unknown; version: number }>(
      "SELECT timezone,channels,version FROM notification_preferences WHERE user_id=$1",
      [userId],
    )
  ).rows[0];
  return NotificationPreferenceSchema.parse(r ?? defaultNotificationPreference);
}
export async function muted(c: PoolClient, userId: string, projectId: string, taskId: string) {
  return !!(
    await c.query(
      "SELECT 1 FROM notification_mutes WHERE user_id=$1 AND project_id=$2 AND (task_id IS NULL OR task_id=$3) AND muted LIMIT 1",
      [userId, projectId, taskId],
    )
  ).rowCount;
}
type Kind = "mention" | "task_change" | "reminder";
type Intent = {
  userId: string;
  projectId: string;
  taskId: string;
  messageId: string | null;
  kind: Kind;
  effectKey: string;
};
function hintEvent(
  organizationId: string,
  userId: string,
  notificationId: string,
  version: number,
  actorId: string,
) {
  return EventSchema.parse({
    eventId: randomUUID(),
    eventType: "notification.changed",
    schemaVersion: 1,
    aggregateId: notificationId,
    aggregateVersion: version,
    organizationId,
    scopeId: userId,
    actorId,
    occurredAt: new Date().toISOString(),
    correlationId: notificationId,
    causationId: notificationId,
    payload: { userId },
  });
}
export async function notificationHint(
  c: PoolClient,
  organizationId: string,
  userId: string,
  notificationId: string,
  version: number,
  actorId: string,
) {
  const event = hintEvent(organizationId, userId, notificationId, version, actorId);
  await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
    event.eventId,
    userId,
    JSON.stringify(event),
  ]);
}
// Source authorization is performed by the caller, before any recipient's effect is persisted.
// A bounded bulk insert avoids one preference/mute/channel/audit round trip per watcher.
async function createBatch(
  c: PoolClient,
  intents: readonly Intent[],
  organizationId: string,
  actorId?: string,
) {
  for (let offset = 0; offset < intents.length; offset += 1000) {
    const chunk = intents.slice(offset, offset + 1000),
      ids = [...new Set(chunk.map((i) => i.userId))];
    const prefs = new Map(
      (
        await c.query<{ user_id: string; timezone: string; channels: unknown; version: number }>(
          "SELECT user_id,timezone,channels,version FROM notification_preferences WHERE user_id=ANY($1::uuid[])",
          [ids],
        )
      ).rows.map((r) => [
        r.user_id,
        NotificationPreferenceSchema.parse({
          timezone: r.timezone,
          channels: r.channels,
          version: r.version,
        }),
      ]),
    );
    const mutes = (
      await c.query<{ user_id: string; project_id: string; task_id: string | null }>(
        "SELECT user_id,project_id,task_id FROM notification_mutes WHERE user_id=ANY($1::uuid[]) AND project_id=ANY($2::uuid[]) AND muted AND (task_id IS NULL OR task_id=ANY($3::uuid[]))",
        [ids, [...new Set(chunk.map((i) => i.projectId))], [...new Set(chunk.map((i) => i.taskId))]],
      )
    ).rows;
    const projectMutes = new Set(mutes.filter((r) => !r.task_id).map((r) => `${r.user_id}:${r.project_id}`));
    const taskMutes = new Set(
      mutes.filter((r) => r.task_id).map((r) => `${r.user_id}:${r.project_id}:${r.task_id}`),
    );
    const rows = chunk.flatMap((i) => {
      const enabled = (prefs.get(i.userId) ?? defaultNotificationPreference).channels[i.kind];
      if (
        (!enabled.inApp && !enabled.email) ||
        projectMutes.has(`${i.userId}:${i.projectId}`) ||
        taskMutes.has(`${i.userId}:${i.projectId}:${i.taskId}`)
      )
        return [];
      return [
        {
          id: randomUUID(),
          user_id: i.userId,
          project_id: i.projectId,
          task_id: i.taskId,
          message_id: i.messageId,
          kind: i.kind,
          effect_key: i.effectKey,
          enabled,
        },
      ];
    });
    if (!rows.length) continue;
    const inserted = new Set(
      (
        await c.query<{ id: string }>(
          `INSERT INTO notifications(id,user_id,project_id,task_id,message_id,kind,effect_key)
 SELECT id,user_id,project_id,task_id,message_id,kind,effect_key FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,user_id uuid,project_id uuid,task_id uuid,message_id uuid,kind text,effect_key text)
 ON CONFLICT(user_id,effect_key) DO NOTHING RETURNING id`,
          [JSON.stringify(rows)],
        )
      ).rows.map((r) => r.id),
    );
    const created = rows.filter((r) => inserted.has(r.id));
    if (!created.length) continue;
    const deliveries = created.flatMap((r) => [
      ...(r.enabled.inApp
        ? [{ id: randomUUID(), notification_id: r.id, channel: "in_app", state: "sent" }]
        : []),
      ...(r.enabled.email
        ? [{ id: randomUUID(), notification_id: r.id, channel: "email", state: "pending" }]
        : []),
    ]);
    await c.query(
      `INSERT INTO notification_deliveries(id,notification_id,channel,state,sent_at)
 SELECT id,notification_id,channel,state,CASE WHEN state='sent' THEN now() END
 FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,notification_id uuid,channel text,state text)`,
      [JSON.stringify(deliveries)],
    );
    const events = created.map((r) => hintEvent(organizationId, r.user_id, r.id, 1, actorId ?? r.user_id));
    await c.query(
      `INSERT INTO outbox_events(id,scope_id,event)
 SELECT id,scope_id,event FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,scope_id uuid,event jsonb)`,
      [JSON.stringify(events.map((e) => ({ id: e.eventId, scope_id: e.scopeId, event: e })))],
    );
    await journalMany(
      c,
      created.map((r) => ({
        organizationId,
        actor: SYSTEM_ACTOR,
        action: "notification.created",
        objectType: "user",
        objectId: r.user_id,
        correlationId: r.id,
      })),
    );
  }
}
// A consumer receipt and all recipients/channels commit together; retries cannot create a second effect.
export async function consumeNotificationEvent(input: DomainEvent) {
  const event = EventSchema.parse(input);
  if (
    !["task.created", "task.updated", "message.created", "message.edited"].includes(event.eventType) ||
    !("taskId" in event.payload)
  )
    return;
  const payload = event.payload;
  if (!payload.taskId) return;
  const taskId = payload.taskId;
  await transaction(async (c) => {
    const receipt = await c.query(
      "INSERT INTO event_effects(consumer,event_id) VALUES('notifications',$1) ON CONFLICT DO NOTHING",
      [event.eventId],
    );
    if (!receipt.rowCount) return;
    const messageId = "messageId" in payload ? payload.messageId : null;
    const source = await notificationSource(c, taskId, event.scopeId, messageId);
    if (!source || source.organization_id !== event.organizationId) return;
    const mentions = messageId && "addedMentions" in payload ? (payload.addedMentions ?? []) : [];
    const current = messageId ? await currentMentionIds(c, taskId, messageId) : [];
    const mentionIds = mentions.filter((id) => current.includes(id));
    const watchers = await notificationWatchers(c, taskId);
    const candidates = [...new Set([...mentionIds, ...watchers])].filter((id) => id !== event.actorId);
    const access = await memberAccess(source.project_id, candidates, c, true);
    const mentionSet = new Set(mentionIds);
    await createBatch(
      c,
      candidates
        .filter((userId) => access.get(userId)?.capabilities.includes("read"))
        .map((userId) => ({
          userId,
          projectId: source.project_id,
          taskId: source.id,
          messageId: mentionSet.has(userId) ? messageId : null,
          kind: mentionSet.has(userId) ? "mention" : "task_change",
          effectKey: event.eventId,
        })),
      source.organization_id,
      event.actorId,
    );
  });
}
export type NotificationMail = { to: string; subject: string; text: string; messageId: string };
const messages = {
  en: {
    subject: "New notification in Polka",
    text: "You have a new notification in Polka. Sign in to see what changed.",
  },
  ru: {
    subject: "Новое уведомление в Полке",
    text: "В Полке есть новое уведомление. Войдите, чтобы посмотреть изменения.",
  },
  "zh-CN": {
    subject: "波尔卡有新通知",
    text: "你在波尔卡中收到了一条新通知。请登录查看更新。",
  },
} satisfies Record<Language, Pick<NotificationMail, "subject" | "text">>;
export type NotificationSend = (mail: NotificationMail) => Promise<void>;
// An error is retryable only if the adapter can prove SMTP has not accepted DATA.
export class NotificationTransportError extends Error {
  constructor(public beforeAcceptance: boolean) {
    super("notification_smtp_failed");
  }
}
type Delivery = {
  id: string;
  notification_id: string;
  user_id: string;
  project_id: string;
  task_id: string;
  message_id: string | null;
  kind: Kind;
  effect_key: string;
  email: string;
  attempts: number;
  token: string;
  organization_id: string;
};
export async function deliverNotification(
  send: NotificationSend | null,
  origin: string,
  afterSend?: () => Promise<void>,
  notificationId?: string,
) {
  if (!send) return "disabled";
  // Expired sends may have been accepted externally. Never put them back into the retry queue.
  await transaction(async (c) => {
    const expired = (
      await c.query<{ notification_id: string }>(
        "UPDATE notification_deliveries SET state='uncertain',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id IN(SELECT id FROM notification_deliveries WHERE channel='email' AND state='sending' AND lease_until<now() ORDER BY lease_until FOR UPDATE SKIP LOCKED LIMIT 100) RETURNING notification_id",
      )
    ).rows;
    for (const row of expired) await outcomeJournal(c, row.notification_id, "uncertain");
  });
  const d = await transaction(async (c) => {
    const row = (
      await c.query<{ id: string }>(
        "SELECT id FROM notification_deliveries WHERE channel='email' AND state='pending' AND (retry_at IS NULL OR retry_at<=now()) AND ($1::uuid IS NULL OR notification_id=$1) ORDER BY updated_at,id FOR UPDATE SKIP LOCKED LIMIT 1",
        [notificationId ?? null],
      )
    ).rows[0];
    if (!row) return null;
    const record = (
      await c.query<Omit<Delivery, "token">>(
        "SELECT d.id,d.attempts,n.id AS notification_id,n.user_id,n.project_id,n.task_id,n.message_id,n.kind,n.effect_key,u.email,u.organization_id FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id JOIN users u ON u.id=n.user_id WHERE d.id=$1",
        [row.id],
      )
    ).rows[0]!;
    const source = await notificationSource(c, record.task_id, record.project_id, record.message_id);
    const access = await memberAccess(record.project_id, [record.user_id], c, true);
    const prefs = await notificationPreference(c, record.user_id);
    const user = (
      await c.query<{
        email_verified: boolean;
        email: string | null;
        interface_language: LanguagePreference;
        browser_language: Language | null;
      }>(
        "SELECT email_verified,email,interface_language,browser_language FROM users WHERE id=$1 AND enabled FOR SHARE",
        [record.user_id],
      )
    ).rows[0];
    const reminderValid =
      record.kind !== "reminder" ||
      (source?.status !== "done" &&
        record.effect_key.startsWith(`due:${record.task_id}:${source?.due_date}:`));
    if (
      !source ||
      !access.get(record.user_id)?.capabilities.includes("read") ||
      !user?.email_verified ||
      !user.email ||
      !prefs.channels[record.kind].email ||
      !reminderValid ||
      (await muted(c, record.user_id, record.project_id, record.task_id))
    ) {
      await c.query("UPDATE notification_deliveries SET state='cancelled',updated_at=now() WHERE id=$1", [
        row.id,
      ]);
      return "skipped" as const;
    }
    const token = randomUUID();
    await c.query(
      "UPDATE notification_deliveries SET state='sending',attempts=attempts+1,lease_token=$2,lease_until=now()+interval '2 minutes',retry_at=NULL,updated_at=now() WHERE id=$1",
      [row.id, token],
    );
    return { ...record, email: user.email, language: deliveryLanguage(user), token };
  });
  if (!d) return "idle";
  if (d === "skipped") return d;
  // No source identifiers or text cross SMTP. Revocation after this SQL claim can only receive this
  // generic entry-point message, never stale protected metadata. All content is hydrated by the app.
  const url = new URL(origin);
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  try {
    await send({
      to: d.email,
      subject: messages[d.language].subject,
      text: messages[d.language].text + "\n" + url.href,
      messageId: `<polka-notification-${d.id}@polka.internal>`,
    });
  } catch (e) {
    const safe = e instanceof NotificationTransportError && e.beforeAcceptance;
    await transaction(async (c) => {
      const state = safe ? (d.attempts >= 5 ? "failed" : "pending") : "uncertain";
      const updated = await c.query(
        "UPDATE notification_deliveries SET state=$3,lease_token=NULL,lease_until=NULL,retry_at=CASE WHEN $3='pending' THEN now()+make_interval(secs=>least(1800,30*power(2,least(attempts,5))::int)) ELSE NULL END,updated_at=now() WHERE id=$1 AND lease_token=$2",
        [d.id, d.token, state],
      );
      if (updated.rowCount) await outcomeJournal(c, d.notification_id, state);
    });
    return safe ? "retry" : "uncertain";
  }
  // Deliberately outside the SMTP catch: a lost SQL commit leaves sending -> expired -> uncertain,
  // without a resend. Hook supports a real fault-injection check of that boundary.
  if (afterSend) await afterSend();
  await pool.query(
    "UPDATE notification_deliveries SET state='sent',sent_at=now(),lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2",
    [d.id, d.token],
  );
  return "sent";
}

// Dates are calendar days, evaluated in each recipient's chosen IANA timezone. The effect receipt
// includes due-date and local day; retries and multiple sweep workers cannot duplicate a reminder.
export async function sweepReminders(now = new Date()) {
  return transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended('polka:notification-reminders',0))");
    const rows = (
      await c.query<{
        task_id: string;
        project_id: string;
        organization_id: string;
        user_id: string;
        due_date: string;
        local_day: string;
      }>(
        `WITH sources AS (${notificationSourcesSQL}), candidates AS (
 SELECT s.id AS task_id,s.project_id,s.organization_id,w.user_id,s.due_date,
 to_char($1::timestamptz AT TIME ZONE coalesce(p.timezone,'UTC'),'YYYY-MM-DD') AS local_day
 FROM sources s JOIN (SELECT task_id,user_id FROM task_assignees UNION SELECT task_id,user_id FROM task_followers) w ON w.task_id=s.id
 JOIN users u ON u.id=w.user_id AND u.enabled AND u.organization_id=s.organization_id
 LEFT JOIN notification_preferences p ON p.user_id=w.user_id
 WHERE s.status<>'done' AND s.due_date IS NOT NULL AND s.due_date::date<=($1::timestamptz AT TIME ZONE coalesce(p.timezone,'UTC'))::date
 ) SELECT * FROM candidates x WHERE NOT EXISTS(SELECT 1 FROM notification_reminder_receipts e WHERE e.user_id=x.user_id AND e.task_id=x.task_id AND e.due_date=x.due_date::date AND e.local_day=x.local_day::date) ORDER BY task_id,user_id LIMIT 200`,
        [now],
      )
    ).rows;
    if (!rows.length) return 0;
    // Even suppressed recipients get a receipt; otherwise the first muted batch starves later tasks.
    await c.query(
      `INSERT INTO notification_reminder_receipts(user_id,task_id,due_date,local_day)
 SELECT user_id,task_id,due_date,local_day FROM jsonb_to_recordset($1::jsonb) AS x(user_id uuid,task_id uuid,due_date date,local_day date) ON CONFLICT DO NOTHING`,
      [JSON.stringify(rows)],
    );
    const projectIds = [...new Set(rows.map((r) => r.project_id))].sort();
    const eligible = new Map<string, Intent[]>();
    for (const projectId of projectIds) {
      const projectRows = rows.filter((r) => r.project_id === projectId);
      const access = await memberAccess(projectId, [...new Set(projectRows.map((r) => r.user_id))], c, true);
      for (const row of projectRows) {
        if (!access.get(row.user_id)?.capabilities.includes("read")) continue;
        const intents = eligible.get(row.organization_id) ?? [];
        intents.push({
          userId: row.user_id,
          projectId: row.project_id,
          taskId: row.task_id,
          messageId: null,
          kind: "reminder",
          effectKey: `due:${row.task_id}:${row.due_date}:${row.local_day}`,
        });
        eligible.set(row.organization_id, intents);
      }
    }
    for (const [organizationId, intents] of eligible) await createBatch(c, intents, organizationId);
    return rows.length;
  });
}

async function outcomeJournal(c: PoolClient, notificationId: string, state: string) {
  const source = (
    await c.query<{ user_id: string; organization_id: string }>(
      "SELECT n.user_id,u.organization_id FROM notifications n JOIN users u ON u.id=n.user_id WHERE n.id=$1",
      [notificationId],
    )
  ).rows[0];
  if (source)
    await journal(c, {
      organizationId: source.organization_id,
      actor: SYSTEM_ACTOR,
      action: "notification.email_" + state,
      objectType: "user",
      objectId: source.user_id,
      correlationId: notificationId,
    });
}
export async function notificationDeliveryStats() {
  return (
    await pool.query<{ state: string; count: number }>(
      "SELECT state,count(*)::int AS count FROM notification_deliveries WHERE channel='email' GROUP BY state ORDER BY state",
    )
  ).rows;
}
