import { randomUUID } from "node:crypto";
import type { PoolClient } from "@polka/db";
import { SYSTEM_ACTOR, type Actor } from "@polka/kernel";
// Administrators' journal (F-007): type, time, author and object IDs. Callers must never pass names,
// titles, text, credentials or tokens; the table has no column that could hold them except reason,
// which only an administrator's own explanation fills.
export type JournalEntry = {
  organizationId: string;
  actor: Pick<Actor, "id"> | typeof SYSTEM_ACTOR;
  action: string;
  objectType:
    | "organization"
    | "user"
    | "team"
    | "project"
    | "task"
    | "page"
    | "upload"
    | "invitation"
    | "database"
    | "database_record"
    | "timer"
    | "time_entry"
    | "estimate"
    | "export";
  objectId: string;
  targetUserId?: string;
  correlationId?: string;
  reason?: string;
};
export async function journal(c: PoolClient, entry: JournalEntry) {
  const system = entry.actor === SYSTEM_ACTOR;
  await c.query(
    "INSERT INTO audit_log(id,organization_id,actor_type,actor_id,action,object_type,object_id,target_user_id,correlation_id,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      randomUUID(),
      entry.organizationId,
      system ? "system" : "user",
      system ? null : (entry.actor as Pick<Actor, "id">).id,
      entry.action,
      entry.objectType,
      entry.objectId,
      entry.targetUserId ?? null,
      entry.correlationId ?? null,
      entry.reason ?? null,
    ],
  );
}

// Bulk consumers retain the same audit policy and caller transaction. Bound each SQL payload.
export async function journalMany(c: PoolClient, entries: readonly JournalEntry[]) {
  for (let offset = 0; offset < entries.length; offset += 1000) {
    const rows = entries.slice(offset, offset + 1000).map((entry) => ({
      id: randomUUID(),
      organization_id: entry.organizationId,
      actor_type: entry.actor === SYSTEM_ACTOR ? "system" : "user",
      actor_id: entry.actor === SYSTEM_ACTOR ? null : (entry.actor as Pick<Actor, "id">).id,
      action: entry.action,
      object_type: entry.objectType,
      object_id: entry.objectId,
      target_user_id: entry.targetUserId ?? null,
      correlation_id: entry.correlationId ?? null,
      reason: entry.reason ?? null,
    }));
    await c.query(
      `INSERT INTO audit_log(id,organization_id,actor_type,actor_id,action,object_type,object_id,target_user_id,correlation_id,reason)
 SELECT id,organization_id,actor_type,actor_id,action,object_type,object_id,target_user_id,correlation_id,reason
 FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,organization_id uuid,actor_type text,actor_id uuid,action text,object_type text,object_id uuid,target_user_id uuid,correlation_id uuid,reason text)`,
      [JSON.stringify(rows)],
    );
  }
}
