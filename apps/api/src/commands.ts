import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import type { z, DomainEvent } from "@polka/contracts";
// Command idempotency (docs/architecture/api-contracts.md): one stored result per actor, command type
// and command ID, inside the command's own transaction; the same ID with other input is a conflict.
// The caller checks the actor's current access to the object before this, so a stored result is
// replayed only to someone who could run the command now; run() holds the invariants and the change.
export async function idempotent<T>(
  c: PoolClient,
  actor: Actor,
  type: string,
  commandId: string,
  input: unknown,
  result: z.ZodType<T>,
  run: () => Promise<T>,
): Promise<T> {
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`${actor.id}:${type}:${commandId}`]);
  const previous = await c.query<{ fingerprint: string; result: unknown }>(
    "SELECT fingerprint,result FROM idempotency_records WHERE actor_id=$1 AND command_type=$2 AND command_id=$3",
    [actor.id, type, commandId],
  );
  if (previous.rows[0]) {
    if (previous.rows[0].fingerprint !== fingerprint)
      throw new DomainError(
        "idempotency_conflict",
        409,
        "Идентификатор команды уже использован с другими данными",
      );
    return result.parse(previous.rows[0].result);
  }
  const value = await run();
  await c.query(
    "INSERT INTO idempotency_records(actor_id,command_type,command_id,fingerprint,result) VALUES($1,$2,$3,$4,$5)",
    [actor.id, type, commandId, fingerprint, JSON.stringify(value ?? null)],
  );
  return value;
}
export function assertVersion(actual: number, expected: number) {
  if (actual !== expected)
    throw new DomainError("conflict", 409, "Данные уже изменены. Обновите страницу и повторите действие.");
}
// Transactional outbox: the event commits with the change; the worker turns it into realtime hints.
export async function emit(
  c: PoolClient,
  actor: Actor,
  event: Pick<DomainEvent, "eventType" | "aggregateId" | "aggregateVersion" | "scopeId" | "payload">,
  commandId: string,
) {
  const envelope: DomainEvent = {
    eventId: randomUUID(),
    schemaVersion: 1,
    organizationId: actor.organizationId,
    actorId: actor.id,
    occurredAt: new Date().toISOString(),
    correlationId: commandId,
    causationId: commandId,
    ...event,
  };
  await c.query("INSERT INTO outbox_events(id,scope_id,event) VALUES($1,$2,$3)", [
    envelope.eventId,
    envelope.scopeId,
    JSON.stringify(envelope),
  ]);
}
