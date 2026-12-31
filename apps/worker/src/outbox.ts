import type { PgBoss } from "pg-boss";
import type { PoolClient } from "@polka/db";
import { EventSchema } from "@polka/contracts";

type PendingEvent = { id: string; event: unknown; dispatch_attempts: number };

export async function dispatchBatch(client: PoolClient, boss: Pick<PgBoss, "send">) {
  const pending = await client.query<PendingEvent>(
    `SELECT id,event,dispatch_attempts FROM outbox_events
     WHERE dispatched_at IS NULL AND quarantined_at IS NULL AND (retry_at IS NULL OR retry_at<=now())
     ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 20`,
  );
  const db = { executeSql: (sql: string, values?: unknown[]) => client.query(sql, values) };
  for (const row of pending.rows) {
    await client.query("SAVEPOINT dispatch_event");
    const parsed = EventSchema.safeParse(row.event);
    try {
      if (!parsed.success) throw new Error("invalid_event");
      const event = parsed.data;
      await boss.send("prototype-event-effect", { eventId: row.id }, { db, singletonKey: row.id });
      if (event.eventType === "invitation.created" && "invitationId" in event.payload)
        await boss.send(
          "invitation-mail",
          { invitationId: event.payload.invitationId },
          { db, singletonKey: event.payload.invitationId },
        );
      if (["task.created", "task.updated", "message.created", "message.edited"].includes(event.eventType))
        await boss.send("notifications-event", { event }, { db, singletonKey: event.eventId });
      if (event.eventType === "file.updated")
        await boss.send("file-lifecycle", null, { db, singletonKey: "sweep" });
      await client.query("SELECT pg_notify($1,$2)", ["polka_events", JSON.stringify(event)]);
      await client.query(
        "UPDATE outbox_events SET dispatched_at=now(),retry_at=NULL,dispatch_error=NULL WHERE id=$1",
        [row.id],
      );
    } catch {
      await client.query("ROLLBACK TO SAVEPOINT dispatch_event");
      const attempts = row.dispatch_attempts + 1;
      const quarantine = !parsed.success || attempts >= 5;
      const reason = parsed.success ? "enqueue_failed" : "invalid_event";
      await client.query(
        `UPDATE outbox_events SET dispatch_attempts=$2,dispatch_error=$3,
          quarantined_at=CASE WHEN $4 THEN now() END,
          retry_at=CASE WHEN NOT $4 THEN now()+$5*interval '1 second' END WHERE id=$1`,
        [row.id, attempts, reason, quarantine, Math.min(300, 5 ** attempts)],
      );
      console.error("outbox_event_failed", { id: row.id, attempts, reason, quarantine });
    }
    await client.query("RELEASE SAVEPOINT dispatch_event");
  }
}
