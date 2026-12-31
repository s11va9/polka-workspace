import { pool, transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  ProfileSchema,
  AdminUserSchema,
  AuditPageSchema,
  type UpdateProfile,
  type UpdateUser,
  type GlobalRole,
  type LanguagePreference,
  type Language,
  type AccountType,
} from "@polka/contracts";
import { journal, lockSession, USER_DISABLED_CHANNEL } from "@polka/identity-port";
import { idempotent, assertVersion } from "../../../commands.js";
import { assertUserChange, assertSuperuserRemains, requireAdministrator } from "../domain/iam.js";
type UserRow = {
  id: string;
  name: string;
  organization_id: string;
  global_role: GlobalRole;
  account_type: AccountType;
  email: string | null;
  position: string | null;
  interface_language: LanguagePreference;
  enabled: boolean;
  version: number;
  created_at: Date;
};
const columns =
  "id,name,organization_id,global_role,account_type,email,position,interface_language,enabled,version,created_at";
const profile = (r: UserRow) =>
  ProfileSchema.parse({
    id: r.id,
    name: r.name,
    organizationId: r.organization_id,
    globalRole: r.global_role,
    accountType: r.account_type,
    email: r.email,
    position: r.position,
    language: r.interface_language,
    version: r.version,
  });
const adminView = (r: UserRow) =>
  AdminUserSchema.parse({
    id: r.id,
    name: r.name,
    email: r.email,
    globalRole: r.global_role,
    accountType: r.account_type,
    enabled: r.enabled,
    version: r.version,
    createdAt: r.created_at.toISOString(),
  });
export async function getProfile(actor: Actor) {
  const r = await pool.query<UserRow>(`SELECT ${columns} FROM users WHERE id=$1`, [actor.id]);
  if (!r.rows[0]) throw new DomainError("unauthorized", 401, "Сессия недействительна");
  return profile(r.rows[0]);
}
// Idempotent hint for background delivery. No preference edit, profile version
// change or write on repeat visits. A stale browser cannot override an explicit choice.
export async function rememberBrowserLanguage(actor: Actor, language: Language) {
  return transaction(async (c) => {
    await c.query(
      `UPDATE users SET browser_language=$3
       WHERE id=$1 AND organization_id=$2 AND enabled AND interface_language='auto'
         AND browser_language IS DISTINCT FROM $3`,
      [actor.id, actor.organizationId, language],
    );
    await lockSession(c, actor);
    return { language };
  });
}
// Only the signed-in person may change their interface language or personal position.
export async function updateProfile(actor: Actor, input: UpdateProfile) {
  return transaction((c) =>
    idempotent(c, actor, "profile.update", input.commandId, input, ProfileSchema, async () => {
      const r = await c.query<UserRow>(`SELECT ${columns} FROM users WHERE id=$1 FOR UPDATE`, [actor.id]);
      if (!r.rows[0]) throw new DomainError("unauthorized", 401, "Сессия недействительна");
      assertVersion(r.rows[0].version, input.expectedVersion);
      const u = await c.query<UserRow>(
        `UPDATE users SET position=$2,interface_language=$3,version=version+1 WHERE id=$1 RETURNING ${columns}`,
        [
          actor.id,
          input.payload.position === undefined ? r.rows[0].position : input.payload.position,
          input.payload.language ?? r.rows[0].interface_language,
        ],
      );
      return profile(u.rows[0]!);
    }),
  );
}
export async function listUsers(actor: Actor) {
  requireAdministrator(actor.globalRole);
  const r = await pool.query<UserRow>(
    `SELECT ${columns} FROM users WHERE organization_id=$1 ORDER BY lower(name),id LIMIT 1000`,
    [actor.organizationId],
  );
  return r.rows.map(adminView);
}
export async function updateUser(actor: Actor, id: string, input: UpdateUser) {
  requireAdministrator(actor.globalRole);
  return transaction(async (c) => {
    // Superusers first, then the actor and the target in ID order, always in this order, so concurrent
    // changes neither deadlock nor both remove "the other" last superuser.
    const superusers = await c.query<{ id: string }>(
      "SELECT id FROM users WHERE organization_id=$1 AND global_role='superuser' AND enabled ORDER BY id FOR UPDATE",
      [actor.organizationId],
    );
    const locked = await c.query<UserRow>(
      `SELECT ${columns} FROM users WHERE id=ANY($1::uuid[]) AND organization_id=$2 ORDER BY id FOR UPDATE`,
      [[actor.id, id], actor.organizationId],
    );
    // The actor's role as it is now: a demotion or disabling that committed while this command waited
    // for the locks applies, also to a replay of an earlier command.
    const self = locked.rows.find((r) => r.id === actor.id);
    if (!self?.enabled) throw new DomainError("unauthorized", 401, "Сессия недействительна");
    requireAdministrator(self.global_role);
    return idempotent(
      c,
      actor,
      "user.update",
      input.commandId,
      { id, ...input },
      AdminUserSchema,
      async () => {
        const row = locked.rows.find((r) => r.id === id);
        if (!row) throw new DomainError("not_found", 404, "Объект не найден");
        const target = { globalRole: row.global_role, enabled: row.enabled };
        const change = input.payload;
        assertUserChange(self.global_role, target, change);
        assertVersion(row.version, input.expectedVersion);
        assertSuperuserRemains(target, change, superusers.rows.filter((s) => s.id !== id).length);
        const u = await c.query<UserRow>(
          `UPDATE users SET enabled=$2,global_role=$3,account_type=$4,version=version+1 WHERE id=$1 RETURNING ${columns}`,
          [
            id,
            change.enabled ?? row.enabled,
            change.globalRole ?? row.global_role,
            change.accountType ?? row.account_type,
          ],
        );
        const updated = u.rows[0]!;
        const entry = {
          organizationId: actor.organizationId,
          actor,
          objectType: "user" as const,
          objectId: id,
          targetUserId: id,
          correlationId: input.commandId,
        };
        if (updated.enabled !== row.enabled)
          await journal(c, { ...entry, action: updated.enabled ? "user.enabled" : "user.disabled" });
        if (updated.global_role !== row.global_role)
          await journal(c, { ...entry, action: "user.role_changed" });
        if (updated.account_type !== row.account_type)
          await journal(c, { ...entry, action: "user.account_type_changed" });
        // Every API process closes the person's sockets when this commits; API and collab checks
        // already refuse the account on its next request.
        if (!updated.enabled) await c.query("SELECT pg_notify($1,$2)", [USER_DISABLED_CHANNEL, id]);
        return adminView(updated);
      },
    );
  });
}
type AuditRow = {
  id: string;
  occurred_at: Date;
  micros: string;
  actor_type: "user" | "system";
  actor_id: string | null;
  action: string;
  object_type: string;
  object_id: string;
  target_user_id: string | null;
  correlation_id: string | null;
  reason: string | null;
};
// Newest first. The cursor is the last entry's exact time (microseconds) and ID.
export async function listAudit(actor: Actor, cursor: string | undefined, limit: number) {
  requireAdministrator(actor.globalRole);
  const position = cursor?.match(/^(\d{1,20})\.([0-9a-f-]{36})$/);
  if (cursor !== undefined && !position)
    throw new DomainError("validation_error", 400, "Некорректный курсор");
  const r = await pool.query<AuditRow>(
    `SELECT id,occurred_at,(extract(epoch FROM occurred_at)*1000000)::bigint::text AS micros,actor_type,actor_id,action,object_type,object_id,target_user_id,correlation_id,reason
     FROM audit_log WHERE organization_id=$1
       AND ($2::bigint IS NULL OR (occurred_at,id) < (timestamptz 'epoch' + $2::bigint * interval '1 microsecond', $3::uuid))
     ORDER BY occurred_at DESC,id DESC LIMIT $4`,
    [actor.organizationId, position?.[1] ?? null, position?.[2] ?? null, limit + 1],
  );
  const rows = r.rows.slice(0, limit);
  const last = rows.at(-1);
  return AuditPageSchema.parse({
    entries: rows.map((row) => ({
      id: row.id,
      occurredAt: row.occurred_at.toISOString(),
      actorType: row.actor_type,
      actorId: row.actor_id,
      action: row.action,
      objectType: row.object_type,
      objectId: row.object_id,
      targetUserId: row.target_user_id,
      correlationId: row.correlation_id,
      reason: row.reason,
    })),
    next: r.rows.length > limit && last ? `${last.micros}.${last.id}` : null,
  });
}
