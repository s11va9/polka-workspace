import { lockSession } from "@polka/identity-port";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  z,
  NotificationPageSchema,
  NotificationPreferenceSchema,
  NotificationMuteResultSchema,
  NotificationReadResultSchema,
  type UpdateNotificationPreference,
  type MuteNotification,
  type ReadNotification,
} from "@polka/contracts";
import { lockActor, readableProjects, requireActiveProject, journal } from "../../identity/index.js";
import { notificationSourcesSQL, notificationMessagesSQL, taskAccess } from "../../tasks/index.js";
import { notificationPreference, notificationHint } from "@polka/notification-delivery";
import { idempotent, assertVersion } from "../../../commands.js";
import { randomUUID } from "node:crypto";
type Row = {
  id: string;
  kind: "mention" | "task_change" | "reminder";
  project_id: string;
  task_id: string;
  message_id: string | null;
  read_at: Date | null;
  version: number;
  created_at: Date;
  key: string;
  title: string;
};
// Source filtering is inside SQL, before cursor/limit/count, never a post-pagination filter.
const visibility = `WITH sources AS (${notificationSourcesSQL}), messages AS (${notificationMessagesSQL}) SELECT n.*,s.title,s.key FROM notifications n JOIN sources s ON s.id=n.task_id AND s.project_id=n.project_id WHERE n.user_id=$1 AND n.project_id=ANY($2::uuid[]) AND EXISTS(SELECT 1 FROM notification_deliveries d WHERE d.notification_id=n.id AND d.channel='in_app' AND d.state='sent') AND (n.message_id IS NULL OR EXISTS(SELECT 1 FROM messages m WHERE m.id=n.message_id AND m.task_id=n.task_id))`;
async function visible(c: PoolClient, actor: Actor) {
  await lockActor(c, actor);
  const projects = await readableProjects(actor, c);
  return [...projects.keys()];
}
export async function readNotifications(actor: Actor, cursor?: string) {
  return transaction(async (c) => {
    const projects = await visible(c, actor),
      args: unknown[] = [actor.id, projects];
    let boundary = "";
    if (cursor) {
      const anchor = (await c.query<Row>(`${visibility} AND n.id=$3`, [...args, cursor])).rows[0];
      if (!anchor) throw new DomainError("not_found", 404, "Уведомление недоступно. Обновите список.");
      args.push(anchor.id);
      boundary = " AND (n.created_at,n.id)<(SELECT created_at,id FROM notifications WHERE id=$3)";
    }
    const rows = (
      await c.query<Row>(`${visibility}${boundary} ORDER BY n.created_at DESC,n.id DESC LIMIT 51`, args)
    ).rows;
    const unread = (
      await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM (${visibility} AND n.read_at IS NULL) allowed`,
        [actor.id, projects],
      )
    ).rows[0]!.n;
    const page = rows.slice(0, 50);
    return NotificationPageSchema.parse({
      notifications: page.map((r) => ({
        id: r.id,
        kind: r.kind,
        projectId: r.project_id,
        task: { id: r.task_id, key: r.key, title: r.title },
        messageId: r.message_id,
        readAt: r.read_at?.toISOString() ?? null,
        version: r.version,
        createdAt: r.created_at.toISOString(),
      })),
      unread,
      nextCursor: rows.length > 50 ? page.at(-1)!.id : null,
    });
  });
}
export async function readPreference(actor: Actor) {
  return transaction(async (c) => {
    await lockActor(c, actor);
    return notificationPreference(c, actor.id);
  });
}
export async function updatePreference(actor: Actor, input: UpdateNotificationPreference) {
  return transaction(async (c) => {
    await lockActor(c, actor);
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "polka:notification-prefs:" + actor.id,
    ]);
    return idempotent(
      c,
      actor,
      "notification.preferences",
      input.commandId,
      input,
      NotificationPreferenceSchema,
      async () => {
        const current = await notificationPreference(c, actor.id);
        assertVersion(current.version, input.expectedVersion);
        const version = current.version + 1;
        await c.query(
          "INSERT INTO notification_preferences(user_id,timezone,channels,version) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET timezone=EXCLUDED.timezone,channels=EXCLUDED.channels,version=EXCLUDED.version,updated_at=now()",
          [actor.id, input.payload.timezone, JSON.stringify(input.payload.channels), version],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "notification.preferences_changed",
          objectType: "user",
          objectId: actor.id,
          correlationId: input.commandId,
        });
        await lockSession(c, actor);
        return { ...input.payload, version };
      },
    );
  });
}
export async function readNotification(actor: Actor, id: string, input: ReadNotification) {
  return transaction(async (c) => {
    const projects = await visible(c, actor);
    const row = (await c.query<Row>(`${visibility} AND n.id=$3 FOR UPDATE OF n`, [actor.id, projects, id]))
      .rows[0];
    if (!row) throw new DomainError("not_found", 404, "Уведомление недоступно");
    await taskAccess(c, actor, row.task_id, "read");
    return idempotent(
      c,
      actor,
      "notification.read",
      input.commandId,
      { id, ...input },
      NotificationReadResultSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        const updated = (
          await c.query<{ read_at: Date; version: number }>(
            "UPDATE notifications SET read_at=coalesce(read_at,now()),version=version+1 WHERE id=$1 RETURNING read_at,version",
            [id],
          )
        ).rows[0]!;
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "notification.read",
          objectType: "user",
          objectId: actor.id,
          correlationId: input.commandId,
        });
        await notificationHint(c, actor.organizationId, actor.id, id, updated.version, actor.id);
        await lockSession(c, actor);
        return { id, readAt: updated.read_at.toISOString(), version: updated.version };
      },
    );
  });
}
export async function readMutes(actor: Actor, projectId: string) {
  return transaction(async (c) => {
    await lockActor(c, actor);
    await requireActiveProject(actor, projectId, "read", c);
    const rows = (
      await c.query<{ project_id: string; task_id: string | null; muted: boolean; version: number }>(
        "SELECT project_id,task_id,muted,version FROM notification_mutes WHERE user_id=$1 AND project_id=$2",
        [actor.id, projectId],
      )
    ).rows;
    return z
      .array(NotificationMuteResultSchema)
      .parse(
        rows.map((r) => ({ projectId: r.project_id, taskId: r.task_id, muted: r.muted, version: r.version })),
      );
  });
}
export async function setMute(actor: Actor, input: MuteNotification) {
  return transaction(async (c) => {
    await lockActor(c, actor);
    const p = input.payload;
    await requireActiveProject(actor, p.projectId, "read", c);
    if (p.taskId) {
      const source = await taskAccess(c, actor, p.taskId, "read");
      if (source.projectId !== p.projectId) throw new DomainError("not_found", 404, "Задача недоступна");
    }
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `polka:notification-mute:${actor.id}:${p.projectId}:${p.taskId ?? "project"}`,
    ]);
    return idempotent(
      c,
      actor,
      "notification.mute",
      input.commandId,
      input,
      NotificationMuteResultSchema,
      async () => {
        const current = (
          await c.query<{ version: number }>(
            "SELECT version FROM notification_mutes WHERE user_id=$1 AND project_id=$2 AND task_id IS NOT DISTINCT FROM $3::uuid",
            [actor.id, p.projectId, p.taskId],
          )
        ).rows[0];
        assertVersion(current?.version ?? 1, input.expectedVersion);
        const version = (current?.version ?? 1) + 1;
        await c.query(
          "INSERT INTO notification_mutes(id,user_id,project_id,task_id,muted,version) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,project_id,task_id) DO UPDATE SET muted=EXCLUDED.muted,version=EXCLUDED.version",
          [randomUUID(), actor.id, p.projectId, p.taskId, p.muted, version],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "notification.mute_changed",
          objectType: "user",
          objectId: actor.id,
          correlationId: input.commandId,
        });
        await lockSession(c, actor);
        return { ...p, version };
      },
    );
  });
}
