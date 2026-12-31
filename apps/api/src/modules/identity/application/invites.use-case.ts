import { randomUUID } from "node:crypto";
import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  AccountRequestSchema,
  InvitationDecisionSchema,
  MyInvitationSchema,
  ProjectInvitationSchema,
  type CreateInvitation,
  type DecideInvitation,
  type InvitationRole,
  type InvitationState,
  type ProjectRole,
  type RevokeInvitation,
} from "@polka/contracts";
import { capabilities, journal, lockVerifiedEmail, lockSession, requireProject } from "@polka/identity-port";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import { requireAdministrator } from "../domain/iam.js";
import { assertAnswerable, assertCooldown, expiresAt, isLive } from "../domain/invites.js";
import { lockProject, membersChanged } from "./acl.use-case.js";
// F-093: invitations by verified email (docs/evidence/S01/invitations-decision.md). The address alone
// decides who may answer: no token, no link that grants anything, no hidden account creation.
type InvitationRow = {
  id: string;
  organization_id: string;
  project_id: string;
  inviter_id: string;
  email: string;
  role: InvitationRole;
  state: InvitationState;
  expires_at: Date;
  created_at: Date;
  decided_by: string | null;
  version: number;
  delivery?: string | null;
};
const view = (r: InvitationRow) =>
  ProjectInvitationSchema.parse({
    id: r.id,
    email: r.email,
    role: r.role,
    state: r.state,
    inviterId: r.inviter_id,
    delivery: r.delivery ?? null,
    createdAt: r.created_at.toISOString(),
    expiresAt: r.expires_at.toISOString(),
    version: r.version,
  });
const columns =
  "i.id,i.organization_id,i.project_id,i.inviter_id,i.email,i.role,i.state,i.expires_at,i.created_at,i.decided_by,i.version";
// The person's own verified address; without one, nobody's invitations are theirs.
async function verifiedAddress(c: PoolClient | typeof pool, actor: Actor) {
  const r = await c.query<{ email: string }>(
    "SELECT email FROM users WHERE id=$1 AND email_verified AND email IS NOT NULL",
    [actor.id],
  );
  return r.rows[0]?.email;
}
// Anyone with the invite capability (managers always, members when granted) invites a member or a guest.
export async function createInvitation(actor: Actor, projectId: string, input: CreateInvitation) {
  const email = input.payload.email.trim().toLowerCase();
  // Current rights first, also for a replay of the same command (as everywhere in identity).
  return transaction(async (c) => {
    await lockProject(c, actor.organizationId, projectId);
    await requireProject(actor, projectId, "invite", c);
    return idempotent(
      c,
      actor,
      "invitation.create",
      input.commandId,
      { projectId, ...input },
      ProjectInvitationSchema,
      async () => {
        const member = await c.query(
          "SELECT 1 FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND u.organization_id=$2 AND u.email=$3 AND u.email_verified",
          [projectId, actor.organizationId, email],
        );
        if (member.rowCount) throw new DomainError("conflict", 409, "Этот человек уже участник проекта");
        const now = new Date();
        const previous = await c.query<InvitationRow>(
          `SELECT ${columns} FROM invitations i WHERE i.project_id=$1 AND i.email=$2 ORDER BY i.created_at DESC LIMIT 1`,
          [projectId, email],
        );
        const last = previous.rows[0];
        assertCooldown(last?.created_at, now);
        // A resend replaces the live invitation: the old one is revoked and never comes back.
        if (last && isLive(last.state)) {
          const revoked = await c.query(
            "UPDATE invitations SET state='revoked',decided_by=$2,decided_at=now(),version=version+1 WHERE id=$1 AND state IN ('pending','pending_account') RETURNING id",
            [last.id, actor.id],
          );
          if (revoked.rowCount)
            await journal(c, {
              organizationId: actor.organizationId,
              actor,
              action: "invitation.revoked",
              objectType: "invitation",
              objectId: last.id,
              correlationId: input.commandId,
            });
        }
        const account = await c.query(
          "SELECT 1 FROM users WHERE organization_id=$1 AND email=$2 AND email_verified",
          [actor.organizationId, email],
        );
        const state = account.rowCount ? "pending" : "pending_account";
        const id = randomUUID();
        const inserted = await c.query<InvitationRow>(
          `INSERT INTO invitations AS i(id,organization_id,project_id,inviter_id,email,role,state,expires_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${columns}`,
          [
            id,
            actor.organizationId,
            projectId,
            actor.id,
            email,
            input.payload.role,
            state,
            expiresAt(state, now),
            now,
          ],
        );
        await c.query("INSERT INTO invitation_deliveries(invitation_id) VALUES($1)", [id]);
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "invitation.created",
          objectType: "invitation",
          objectId: id,
          correlationId: input.commandId,
        });
        // The worker sends the mail after this commits (transactional outbox).
        await emit(
          c,
          actor,
          {
            eventType: "invitation.created",
            aggregateId: id,
            aggregateVersion: 1,
            scopeId: projectId,
            payload: { invitationId: id },
          },
          input.commandId,
        );
        return view({ ...inserted.rows[0]!, delivery: "queued" });
      },
    );
  });
}
export async function listProjectInvitations(actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "invite");
  const r = await pool.query<InvitationRow>(
    `SELECT ${columns},d.state AS delivery FROM invitations i LEFT JOIN invitation_deliveries d ON d.invitation_id=i.id WHERE i.project_id=$1 AND i.organization_id=$2 ORDER BY i.created_at DESC LIMIT 100`,
    [projectId, actor.organizationId],
  );
  return r.rows.map(view);
}
// The inviter (while still allowed to invite) or anyone who manages members revokes a live invitation.
export async function revokeInvitation(
  actor: Actor,
  projectId: string,
  invitationId: string,
  input: RevokeInvitation,
) {
  return transaction(async (c) => {
    await lockProject(c, actor.organizationId, projectId);
    const access = await requireProject(actor, projectId, "read", c);
    const r = await c.query<InvitationRow>(
      `SELECT ${columns} FROM invitations i WHERE i.id=$1 AND i.project_id=$2 FOR UPDATE`,
      [invitationId, projectId],
    );
    const row = r.rows[0];
    if (!row) throw new DomainError("not_found", 404, "Приглашение не найдено");
    const own = row.inviter_id === actor.id && access.capabilities.includes("invite");
    if (!own && !access.capabilities.includes("manage_members"))
      throw new DomainError("forbidden", 403, "Недостаточно прав");
    return idempotent(
      c,
      actor,
      "invitation.revoke",
      input.commandId,
      { projectId, invitationId, ...input },
      ProjectInvitationSchema,
      async () => {
        assertVersion(row.version, input.expectedVersion);
        if (!isLive(row.state)) throw new DomainError("conflict", 409, "Приглашение больше не действует");
        const u = await c.query<InvitationRow>(
          `UPDATE invitations AS i SET state='revoked',decided_by=$2,decided_at=now(),version=version+1 WHERE i.id=$1 RETURNING ${columns}`,
          [invitationId, actor.id],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "invitation.revoked",
          objectType: "invitation",
          objectId: invitationId,
          correlationId: input.commandId,
        });
        return view(u.rows[0]!);
      },
    );
  });
}
// The signed-in person's live invitations: only for their verified address, only in active projects.
export async function myInvitations(actor: Actor) {
  const email = await verifiedAddress(pool, actor);
  if (!email) return [];
  const r = await pool.query<{
    id: string;
    project_id: string;
    project_name: string;
    inviter_name: string;
    role: InvitationRole;
    expires_at: Date;
  }>(
    "SELECT i.id,i.project_id,p.name AS project_name,u.name AS inviter_name,i.role,i.expires_at FROM invitations i JOIN projects p ON p.id=i.project_id JOIN users u ON u.id=i.inviter_id WHERE i.organization_id=$1 AND i.email=$2 AND i.state IN ('pending','pending_account') AND i.expires_at>now() AND p.archived_at IS NULL ORDER BY i.created_at DESC",
    [actor.organizationId, email],
  );
  return r.rows.map((row) =>
    MyInvitationSchema.parse({
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      inviterName: row.inviter_name,
      role: row.role,
      expiresAt: row.expires_at.toISOString(),
    }),
  );
}
// Loads an invitation for the holder of this verified address; anyone else gets the same answer as
// for a missing one.
async function forRecipient(
  c: PoolClient,
  actor: Actor,
  email: string | undefined,
  invitationId: string,
  lock: boolean,
) {
  const r = await c.query<InvitationRow>(
    `SELECT ${columns} FROM invitations i WHERE i.id=$1 AND i.organization_id=$2 ${lock ? "FOR UPDATE" : ""}`,
    [invitationId, actor.organizationId],
  );
  const row = r.rows[0];
  if (!row || !email || row.email !== email)
    throw new DomainError("not_found", 404, "Приглашение не найдено");
  return row;
}
// Accepting re-checks everything at that moment: the invitation is live, the project active and the
// inviter still allowed to invite. Membership, the accepted state, journal and event commit together;
// a repeated or concurrent accept by the same person never creates a second membership or a new role.
export async function acceptInvitation(actor: Actor, invitationId: string, input: DecideInvitation) {
  return transaction(async (c) => {
    // The project, then the person's account, then the invitation (create and revoke also lock the
    // project before the invitation). The account lock reads the address, enabled state and session
    // after the project wait, and holds the account until commit; lockSession checks revocation after
    // all later waits before commit. Only the recipient
    // gets past this point, also with a replay. A stranger is turned away before any lock.
    const peek = await forRecipient(c, actor, await verifiedAddress(c, actor), invitationId, false);
    const version = await lockProject(c, actor.organizationId, peek.project_id);
    const row = await forRecipient(c, actor, await lockVerifiedEmail(c, actor), invitationId, true);
    const decision = await idempotent(
      c,
      actor,
      "invitation.accept",
      input.commandId,
      { invitationId, ...input },
      InvitationDecisionSchema,
      async () => {
        const done = { invitationId, projectId: row.project_id, state: "accepted" as const };
        if (row.state === "accepted" && row.decided_by === actor.id) return done;
        assertAnswerable(row.state, row.expires_at, new Date());
        const project = await c.query<{ archived: boolean }>(
          "SELECT archived_at IS NOT NULL AS archived FROM projects WHERE id=$1",
          [row.project_id],
        );
        if (project.rows[0]?.archived) throw new DomainError("conflict", 409, "Проект в архиве");
        // The inviter's membership and account stay as checked until the membership commits.
        const inviter = await c.query<{ role: ProjectRole; granted: string[]; denied: string[] }>(
          "SELECT m.role,m.granted,m.denied FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND m.user_id=$2 AND u.enabled FOR SHARE OF m,u",
          [row.project_id, row.inviter_id],
        );
        const allowed = inviter.rows[0];
        if (!allowed || !capabilities(allowed.role, allowed.granted, allowed.denied).includes("invite"))
          throw new DomainError("conflict", 409, "Пригласивший больше не может приглашать в этот проект");
        // An existing member keeps the role they have: an invitation never changes it silently.
        await c.query(
          "INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT (project_id,user_id) DO NOTHING",
          [row.project_id, actor.id, row.role],
        );
        await c.query(
          "UPDATE invitations SET state='accepted',decided_by=$2,decided_at=now(),version=version+1 WHERE id=$1",
          [invitationId, actor.id],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "invitation.accepted",
          objectType: "invitation",
          objectId: invitationId,
          targetUserId: actor.id,
          correlationId: input.commandId,
        });
        await membersChanged(c, actor, row.project_id, version, input.commandId);
        return done;
      },
    );
    // Includes stored replay. No membership/audit/outbox becomes visible if logout won any wait.
    await lockSession(c, actor);
    return decision;
  });
}
export async function declineInvitation(actor: Actor, invitationId: string, input: DecideInvitation) {
  return transaction(async (c) => {
    // The account, then the invitation, as in accept.
    const row = await forRecipient(c, actor, await lockVerifiedEmail(c, actor), invitationId, true);
    const decision = await idempotent(
      c,
      actor,
      "invitation.decline",
      input.commandId,
      { invitationId, ...input },
      InvitationDecisionSchema,
      async () => {
        const done = { invitationId, projectId: row.project_id, state: "declined" as const };
        if (row.state === "declined" && row.decided_by === actor.id) return done;
        assertAnswerable(row.state, row.expires_at, new Date());
        await c.query(
          "UPDATE invitations SET state='declined',decided_by=$2,decided_at=now(),version=version+1 WHERE id=$1",
          [invitationId, actor.id],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "invitation.declined",
          objectType: "invitation",
          objectId: invitationId,
          correlationId: input.commandId,
        });
        return done;
      },
    );
    // Includes stored replay. No membership/audit/outbox becomes visible if logout won any wait.
    await lockSession(c, actor);
    return decision;
  });
}
// Administrators create accounts for invited addresses that have none: the address, who asked and
// when. Never the project.
export async function accountRequests(actor: Actor) {
  requireAdministrator(actor.globalRole);
  const r = await pool.query<{ email: string; inviter_id: string; created_at: Date }>(
    `SELECT DISTINCT ON (i.email) i.email,i.inviter_id,i.created_at FROM invitations i
     WHERE i.organization_id=$1 AND i.state='pending_account' AND i.expires_at>now()
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.organization_id=i.organization_id AND u.email=i.email AND u.email_verified)
     ORDER BY i.email,i.created_at`,
    [actor.organizationId],
  );
  return r.rows.map((row) =>
    AccountRequestSchema.parse({
      email: row.email,
      requestedBy: row.inviter_id,
      requestedAt: row.created_at.toISOString(),
    }),
  );
}
