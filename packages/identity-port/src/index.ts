import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { Id, type Capability, type GlobalRole, type AccountType } from "@polka/contracts";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, SYSTEM_ACTOR, type Actor } from "@polka/kernel";
import { capabilities, type ProjectAccess } from "./policy.js";
import { journal } from "./journal.js";
export { capabilities, type ProjectAccess } from "./policy.js";
export { journal, journalMany, type JournalEntry } from "./journal.js";
export { accountLanguage, deliveryLanguage } from "./language.js";
export {
  deliverInvitation,
  expireInvitations,
  type InvitationMail,
  type DeliveryOutcome,
} from "./invitations.js";
// Other API processes and the realtime server learn about these through PostgreSQL NOTIFY.
export const SESSION_REVOKED_CHANNEL = "polka_session_revoked";
export const USER_DISABLED_CHANNEL = "polka_user_disabled";
const issuer = required("OIDC_ISSUER");
function required(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(key + " is required");
  return value;
}
const jwks = createRemoteJWKSet(
  new URL(process.env.OIDC_JWKS_URL ?? issuer + "/protocol/openid-connect/certs"),
);
type UserRow = {
  id: string;
  organization_id: string;
  email: string | null;
  email_verified: boolean;
  email_claims_iat: string;
  enabled: boolean;
  global_role: GlobalRole;
  account_type: AccountType;
  revoked: boolean;
};
async function lookup(id: string, sessionId: string | null) {
  const result = await pool.query<UserRow>(
    "SELECT id,organization_id,email,email_verified,email_claims_iat,enabled,global_role,account_type,EXISTS (SELECT 1 FROM revoked_sessions WHERE sid=$2) AS revoked FROM users WHERE id=$1",
    [id, sessionId],
  );
  return result.rows[0];
}
// The verified email of the token, if any: install grants and invitations (F-093) are matched against it.
const verifiedEmail = (claims: JWTPayload) => {
  const email = text(claims.email, 254)?.toLowerCase();
  return claims.email_verified === true && email !== undefined && email.length >= 3 ? email : undefined;
};
// Once an address belongs to an account, invitations waiting for that account wait for its answer.
async function addressHasAccount(c: PoolClient, organizationId: string, email: string) {
  await c.query(
    "UPDATE invitations SET state='pending',version=version+1 WHERE organization_id=$1 AND email=$2 AND state='pending_account'",
    [organizationId, email],
  );
}
// The one-time install grant (bootstrap_grants) of a verified address, consumed by whoever takes it first.
async function takeGrant(c: PoolClient, organizationId: string, email: string) {
  return (
    await c.query<{ global_role: GlobalRole; name: string }>(
      "DELETE FROM bootstrap_grants WHERE organization_id=$1 AND email=$2 RETURNING global_role,name",
      [organizationId, email],
    )
  ).rows[0];
}
const grantJournal = (organizationId: string, id: string) => ({
  organizationId,
  actor: SYSTEM_ACTOR,
  action: "user.role_granted",
  objectType: "user" as const,
  objectId: id,
  targetUserId: id,
  reason: "Команда установки: первый суперпользователь",
});
// Keep the latest signed email snapshot, including loss of verification. Older still-valid
// tokens may authenticate but cannot restore a previous address or consume its bootstrap grant.
// A newly verified address also takes the invitations waiting for an account (F-093).
async function syncEmail(user: UserRow, claims: JWTPayload) {
  const email = text(claims.email, 254)?.toLowerCase() ?? null;
  const verified = verifiedEmail(claims) !== undefined;
  const issuedAt = claims.iat!;
  try {
    await transaction(async (c) => {
      const current = (
        await c.query<UserRow>(
          "SELECT id,organization_id,email,email_verified,email_claims_iat,enabled FROM users WHERE id=$1 FOR UPDATE",
          [user.id],
        )
      ).rows[0];
      if (!current?.enabled || issuedAt < Number(current.email_claims_iat)) return;
      const sameSecond = issuedAt === Number(current.email_claims_iat);
      const revoked = await c.query("SELECT 1 FROM revoked_sessions WHERE sid=$1", [claims.sid ?? null]);
      if (revoked.rowCount) return;
      // Conflicting snapshots in the same second revoke grant eligibility for both addresses.
      // Neither snapshot can confirm it again until a token issued in a later second arrives.
      if (sameSecond && verified && (current.email !== email || !current.email_verified)) {
        if (current.email_verified)
          await c.query("UPDATE users SET email_verified=false WHERE id=$1", [user.id]);
        return;
      }
      await c.query("UPDATE users SET email=$2,email_verified=$3,email_claims_iat=$4 WHERE id=$1", [
        user.id,
        email,
        verified,
        issuedAt,
      ]);
      if (!verified || !email) return;
      await addressHasAccount(c, user.organization_id, email);
      const grant = await takeGrant(c, user.organization_id, email);
      if (!grant) return;
      await c.query("UPDATE users SET global_role=$2,version=version+1 WHERE id=$1", [
        user.id,
        grant.global_role,
      ]);
      await journal(c, grantJournal(user.organization_id, user.id));
    });
  } catch {
    console.error("user_email_sync_failed");
    throw new DomainError(
      "identity_sync_unavailable",
      503,
      "Не удалось проверить учётную запись. Повторите позже.",
    );
  }
}
const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() && !/\p{Cc}/u.test(value)
    ? value.trim().slice(0, max)
    : undefined;
// F-005: accounts are created by administrators in Keycloak (later also by AD); the application
// learns about a person at their first sign-in. Everyone starts as an internal "user"; only the
// one-time install grant (bootstrap_grants) can make the first superuser, and only for a verified email.
async function provision(claims: JWTPayload, id: string) {
  const email = text(claims.email, 254)?.toLowerCase();
  const verified = verifiedEmail(claims) !== undefined;
  try {
    await transaction(async (c) => {
      const organizations = await c.query<{ id: string }>("SELECT id FROM organizations ORDER BY id LIMIT 2");
      const organization = organizations.rows[0]?.id;
      if (!organization || organizations.rows.length !== 1) {
        console.error("user_provisioning_without_single_organization");
        return;
      }
      const name = text(claims.name, 200) ?? text(claims.preferred_username, 200) ?? "Сотрудник";
      const inserted = await c.query(
        "INSERT INTO users(id,organization_id,name,email,email_verified,global_role,email_claims_iat) VALUES($1,$2,$3,$4,$5,'user',$6) ON CONFLICT (id) DO NOTHING",
        [id, organization, name, email ?? null, verified, claims.iat],
      );
      if (!inserted.rowCount) return;
      if (verified && email) await addressHasAccount(c, organization, email);
      await journal(c, {
        organizationId: organization,
        actor: { id },
        action: "user.provisioned",
        objectType: "user",
        objectId: id,
      });
      const grant = verified && email ? await takeGrant(c, organization, email) : undefined;
      if (grant) {
        await c.query("UPDATE users SET global_role=$2,name=$3,version=version+1 WHERE id=$1", [
          id,
          grant.global_role,
          grant.name,
        ]);
        await journal(c, grantJournal(organization, id));
      }
    });
  } catch {
    // For example the same email under another Keycloak account: an administrator has to resolve it.
    console.error("user_provisioning_failed");
  }
}
export async function authenticate(token: string): Promise<Actor> {
  let claims;
  try {
    claims = (await jwtVerify(token, jwks, { issuer, audience: "polka-api", algorithms: ["RS256"] })).payload;
  } catch {
    throw new DomainError("unauthorized", 401, "Войдите в систему");
  }
  const id = Id.safeParse(claims.sub);
  if (!id.success || !claims.exp || !Number.isSafeInteger(claims.iat) || claims.iat! <= 0)
    throw new DomainError("unauthorized", 401, "Сессия недействительна");
  const sessionId = typeof claims.sid === "string" ? claims.sid : null;
  let user = await lookup(id.data, sessionId);
  if (!user) {
    await provision(claims, id.data);
    user = await lookup(id.data, sessionId);
  }
  if (!user || !user.enabled || user.revoked)
    throw new DomainError("unauthorized", 401, "Сессия недействительна");
  const email = text(claims.email, 254)?.toLowerCase() ?? null;
  const verified = verifiedEmail(claims) !== undefined;
  if (
    claims.iat! > Number(user.email_claims_iat) ||
    user.email !== email ||
    user.email_verified !== verified
  ) {
    await syncEmail(user, claims);
    user = await lookup(id.data, sessionId);
  }
  if (!user || !user.enabled || user.revoked)
    throw new DomainError("unauthorized", 401, "Сессия недействительна");
  return {
    id: user.id,
    organizationId: user.organization_id,
    expiresAt: claims.exp * 1000,
    ...(sessionId ? { sessionId } : {}),
    globalRole: user.global_role,
    accountType: user.account_type,
  };
}
// The actor's account as the database has it now, share-locked until the command commits: a role
// change, disabling or new email snapshot cannot commit until the command ends. Session revocation
// is only a snapshot here; invitation decisions use lockSession at their final commit boundary.
async function lockAccount(c: PoolClient, actor: Actor) {
  const r = await c.query<UserRow>(
    "SELECT id,organization_id,email,email_verified,email_claims_iat,enabled,global_role,account_type,EXISTS (SELECT 1 FROM revoked_sessions WHERE sid=$3) AS revoked FROM users WHERE id=$1 AND organization_id=$2 FOR SHARE OF users",
    [actor.id, actor.organizationId, actor.sessionId ?? null],
  );
  const user = r.rows[0];
  if (!user?.enabled || user.revoked) throw new DomainError("unauthorized", 401, "Сессия недействительна");
  return user;
}
export async function lockActor(c: PoolClient, actor: Actor): Promise<Actor> {
  const user = await lockAccount(c, actor);
  return { ...actor, globalRole: user.global_role, accountType: user.account_type };
}
// The actor's verified address under the same lock, for commands addressed to an email (F-093).
export async function lockVerifiedEmail(c: PoolClient, actor: Actor): Promise<string | undefined> {
  const user = await lockAccount(c, actor);
  return user.email_verified && user.email ? user.email : undefined;
}
// A final commit guard for invitation decisions. Acquire separately from the revoked lookup:
// READ COMMITTED must take a fresh snapshot after a concurrent logout releases the advisory lock.
// Run after object/idempotency waits; rejection rolls back the whole decision, including a replay.
export async function lockSession(c: PoolClient, actor: Actor): Promise<void> {
  if (actor.sessionId) {
    await c.query("SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))", [
      `polka:session:${actor.sessionId}`,
    ]);
    const revoked = await c.query("SELECT 1 FROM revoked_sessions WHERE sid=$1", [actor.sessionId]);
    if (revoked.rowCount) throw new DomainError("unauthorized", 401, "Сессия недействительна");
  }
  if (actor.expiresAt <= Date.now()) throw new DomainError("unauthorized", 401, "Сессия недействительна");
}
export function bearer(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("Bearer ") || value.length > 8192)
    throw new DomainError("unauthorized", 401, "Войдите в систему");
  return value.slice(7);
}
// The actor's current rights in a project, or null without an active membership. Every check also
// rejects a disabled account and a revoked OIDC session, so realtime and collab stop at once.
export async function projectAccess(
  actor: Actor,
  projectId: string,
  client?: PoolClient,
): Promise<ProjectAccess | null> {
  const result = await (client ?? pool).query<{
    role: ProjectAccess["role"];
    granted: string[];
    denied: string[];
    archived: boolean;
  }>(
    `SELECT m.role,m.granted,m.denied,p.archived_at IS NOT NULL AS archived FROM project_members m JOIN projects p ON p.id=m.project_id JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND m.user_id=$2 AND p.organization_id=$3 AND u.enabled=true AND u.organization_id=p.organization_id AND NOT EXISTS (SELECT 1 FROM revoked_sessions r WHERE r.sid=$4) ${client ? "FOR SHARE OF m,u" : ""}`,
    [projectId, actor.id, actor.organizationId, actor.sessionId ?? null],
  );
  const row = result.rows[0];
  return row
    ? { role: row.role, capabilities: capabilities(row.role, row.granted, row.denied, row.archived) }
    : null;
}
// Current rights of other people in a project (assignees, followers), for those with an enabled
// account and a membership. With lock the memberships are share-locked until the command commits, so
// a concurrent removal or role change waits and the check stays true for the change it guards.
export async function memberAccess(
  projectId: string,
  userIds: readonly string[],
  client?: PoolClient,
  lock = false,
): Promise<Map<string, ProjectAccess>> {
  if (!userIds.length) return new Map();
  const result = await (client ?? pool).query<{
    user_id: string;
    role: ProjectAccess["role"];
    granted: string[];
    denied: string[];
    archived: boolean;
  }>(
    `SELECT m.user_id,m.role,m.granted,m.denied,p.archived_at IS NOT NULL AS archived FROM project_members m JOIN projects p ON p.id=m.project_id JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND m.user_id=ANY($2::uuid[]) AND u.enabled AND u.organization_id=p.organization_id ORDER BY m.user_id ${lock ? "FOR SHARE OF m" : ""}`,
    [projectId, userIds],
  );
  return new Map(
    result.rows.map((row) => [
      row.user_id,
      { role: row.role, capabilities: capabilities(row.role, row.granted, row.denied, row.archived) },
    ]),
  );
}
// Display names of people in the organization (assignees, authors); nothing else about them.
export async function people(
  organizationId: string,
  ids: readonly string[],
  client?: PoolClient,
): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const result = await (client ?? pool).query<{ id: string; name: string }>(
    "SELECT id,name FROM users WHERE organization_id=$1 AND id=ANY($2::uuid[])",
    [organizationId, ids],
  );
  return new Map(result.rows.map((row) => [row.id, row.name]));
}
// Every project the actor can read: active membership with the read capability (guests see only
// objects shared with them, F-049). Lists, counts and search start from this set.
export async function readableProjects(
  actor: Actor,
  client?: PoolClient,
): Promise<Map<string, ProjectAccess>> {
  const result = await (client ?? pool).query<{
    project_id: string;
    role: ProjectAccess["role"];
    granted: string[];
    denied: string[];
    archived: boolean;
  }>(
    `SELECT m.project_id,m.role,m.granted,m.denied,p.archived_at IS NOT NULL AS archived FROM project_members m JOIN projects p ON p.id=m.project_id JOIN users u ON u.id=m.user_id WHERE m.user_id=$1 AND p.organization_id=$2 AND u.enabled=true AND NOT EXISTS (SELECT 1 FROM revoked_sessions r WHERE r.sid=$3) ORDER BY m.project_id ${client ? "FOR SHARE OF m,u" : ""}`,
    [actor.id, actor.organizationId, actor.sessionId ?? null],
  );
  const readable = new Map<string, ProjectAccess>();
  for (const row of result.rows) {
    const access = {
      role: row.role,
      capabilities: capabilities(row.role, row.granted, row.denied, row.archived),
    };
    if (access.capabilities.includes("read")) readable.set(row.project_id, access);
  }
  return readable;
}
// Without read access the project does not exist for the actor (404); with read access but without
// the needed capability the answer is 403.
export async function requireProject(
  actor: Actor,
  projectId: string,
  needed: Capability | readonly Capability[],
  client?: PoolClient,
): Promise<ProjectAccess> {
  const access = await projectAccess(actor, projectId, client);
  if (!access?.capabilities.includes("read")) throw new DomainError("not_found", 404, "Объект не найден");
  for (const capability of typeof needed === "string" ? [needed] : needed)
    if (!access.capabilities.includes(capability))
      throw new DomainError("forbidden", 403, "Недостаточно прав");
  return access;
}
// A read-capability operation that still mutates state (personal following) must hold the
// project's archive state too. Lock the project BEFORE memberships, matching archive/role changes.
export async function requireActiveProject(
  actor: Actor,
  projectId: string,
  needed: Capability | readonly Capability[],
  client: PoolClient,
): Promise<ProjectAccess> {
  const project = await client.query<{ archived: boolean }>(
    "SELECT archived_at IS NOT NULL AS archived FROM projects WHERE id=$1 AND organization_id=$2 FOR SHARE",
    [projectId, actor.organizationId],
  );
  const access = await requireProject(actor, projectId, needed, client);
  if (project.rows[0]?.archived)
    throw new DomainError("forbidden", 403, "Проект в архиве доступен только для чтения");
  return access;
}
export { requirePage, pageReaders, PAGE_READER_BATCH_LIMIT, PAGE_SCOPE_CHANGED_CHANNEL } from "./pages.js";

const BACKCHANNEL_LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";
// A logout token is addressed to the client whose session ended; sessions of other clients are not ours.
const logoutClients = (process.env.OIDC_LOGOUT_CLIENTS ?? "polka-web").split(",");
// OIDC Back-Channel Logout: Keycloak posts a signed logout token when a session ends.
// The session stays revoked for an hour, longer than any access token it could have issued.
export async function revokeSession(logoutToken: string): Promise<string> {
  let claims;
  try {
    claims = (
      await jwtVerify(logoutToken, jwks, {
        issuer,
        audience: logoutClients,
        algorithms: ["RS256"],
        maxTokenAge: "5m",
      })
    ).payload;
  } catch {
    throw new DomainError("validation_error", 400, "Недействительный logout token");
  }
  const events = claims.events as Record<string, unknown> | undefined;
  const sid = claims.sid;
  if (!events || typeof events !== "object" || !(BACKCHANNEL_LOGOUT_EVENT in events) || "nonce" in claims)
    throw new DomainError("validation_error", 400, "Недействительный logout token");
  if (typeof sid !== "string" || !sid || sid.length > 256)
    throw new DomainError("validation_error", 400, "Недействительный logout token");
  await transaction(async (c) => {
    // Serialize logout with the invitation's final authorization/commit boundary.
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`polka:session:${sid}`]);
    await c.query(
      "INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour') ON CONFLICT (sid) DO UPDATE SET expires_at=EXCLUDED.expires_at",
      [sid],
    );
    await c.query("DELETE FROM revoked_sessions WHERE expires_at<now()");
    const subject = Id.safeParse(claims.sub);
    const user = await c.query<{ organization_id: string }>("SELECT organization_id FROM users WHERE id=$1", [
      subject.success ? subject.data : null,
    ]);
    const organizationId = user.rows[0]?.organization_id;
    if (organizationId && subject.success)
      await journal(c, {
        organizationId,
        actor: SYSTEM_ACTOR,
        action: "session.revoked",
        objectType: "user",
        objectId: subject.data,
        targetUserId: subject.data,
      });
    await c.query("SELECT pg_notify($1,$2)", [SESSION_REVOKED_CHANNEL, sid]);
  });
  return sid;
}

// Internal realtime recipient port: input actors have already passed cryptographic authentication.
// One SQL statement per scope, regardless of sockets/users; current enablement, session and read ACL.
export const realtimeActorKey = (actor: Pick<Actor, "id" | "sessionId">) =>
  actor.id + ":" + (actor.sessionId ?? "");
export async function realtimeRecipients(
  actors: readonly Actor[],
  scopeId: string,
  userScope = false,
): Promise<Set<string>> {
  if (!actors.length) return new Set();
  const result = await pool.query<{
    id: string;
    session_id: string | null;
    role: ProjectAccess["role"] | null;
    granted: string[] | null;
    denied: string[] | null;
    archived: boolean | null;
  }>(
    `WITH actors AS(SELECT * FROM jsonb_to_recordset($1::jsonb) AS a(id uuid,organization_id uuid,session_id text))
 SELECT a.id,a.session_id,m.role,m.granted,m.denied,p.archived_at IS NOT NULL AS archived
 FROM actors a JOIN users u ON u.id=a.id AND u.organization_id=a.organization_id
 LEFT JOIN project_members m ON m.user_id=a.id AND m.project_id=$2
 LEFT JOIN projects p ON p.id=m.project_id AND p.organization_id=a.organization_id
 WHERE u.enabled AND NOT EXISTS(SELECT 1 FROM revoked_sessions r WHERE r.sid=a.session_id)
 AND (($3::boolean AND a.id=$2) OR (NOT $3 AND p.id IS NOT NULL))`,
    [
      JSON.stringify(
        actors.map((a) => ({ id: a.id, organization_id: a.organizationId, session_id: a.sessionId ?? null })),
      ),
      scopeId,
      userScope,
    ],
  );
  return new Set(
    result.rows
      .filter(
        (r) =>
          userScope ||
          (r.role &&
            capabilities(r.role, r.granted ?? [], r.denied ?? [], r.archived ?? false).includes("read")),
      )
      .map((r) => realtimeActorKey({ id: r.id, ...(r.session_id ? { sessionId: r.session_id } : {}) })),
  );
}
