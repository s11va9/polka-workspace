import { pool, transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  MemberSchema,
  UnmanagedProjectSchema,
  Id,
  z,
  type AssignManager,
  type MemberDeny,
  type MemberGrant,
  type ProjectRole,
  type RemoveMember,
  type UpdateMember,
} from "@polka/contracts";
import { journal, lockActor, requireProject } from "@polka/identity-port";
import { idempotent, assertVersion, emit } from "../../../commands.js";
import { requireAdministrator } from "../domain/iam.js";
import { assertManagerRemains, nextMembership } from "../domain/acl.js";
type MemberRow = {
  user_id: string;
  name: string;
  role: ProjectRole;
  granted: MemberGrant[];
  denied: MemberDeny[];
  position: string | null;
  profile_position: string | null;
  enabled: boolean;
  version: number;
};
const member = (r: MemberRow) =>
  MemberSchema.parse({
    userId: r.user_id,
    name: r.name,
    role: r.role,
    position: r.position ?? r.profile_position,
    projectPosition: r.position,
    granted: r.granted,
    denied: r.denied,
    active: r.enabled,
    version: r.version,
  });
const memberColumns =
  "m.user_id,u.name,m.role,m.granted,m.denied,m.position,u.position AS profile_position,u.enabled,m.version";
// Membership changes of one project are serialized on the project row, so the "last active manager"
// check and the change commit together.
export async function lockProject(c: PoolClient, organizationId: string, projectId: string) {
  const r = await c.query<{ version: number }>(
    "SELECT version FROM projects WHERE id=$1 AND organization_id=$2 FOR UPDATE",
    [projectId, organizationId],
  );
  if (!r.rows[0]) throw new DomainError("not_found", 404, "Объект не найден");
  return r.rows[0].version;
}
// A hint for open screens of the project; membership itself has no aggregate ID of its own, so the
// event carries the project and its current version.
export async function membersChanged(
  c: PoolClient,
  actor: Actor,
  projectId: string,
  version: number,
  commandId: string,
) {
  await emit(
    c,
    actor,
    {
      eventType: "project.members_changed",
      aggregateId: projectId,
      aggregateVersion: version,
      scopeId: projectId,
      payload: { projectId },
    },
    commandId,
  );
}
async function members(c: PoolClient, projectId: string) {
  return (
    await c.query<MemberRow>(
      `SELECT ${memberColumns} FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY m.user_id`,
      [projectId],
    )
  ).rows;
}
const activeManagers = (rows: MemberRow[], except: string) =>
  rows.filter((r) => r.user_id !== except && r.role === "manager" && r.enabled).length;
// Used by workspace when a project is created: the creator becomes its manager in the same transaction.
export async function addCreatorAsManager(c: PoolClient, projectId: string, actor: Actor) {
  await c.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'manager')", [
    projectId,
    actor.id,
  ]);
}
export async function listMembers(actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "read");
  const r = await pool.query<MemberRow>(
    `SELECT ${memberColumns} FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 ORDER BY CASE m.role WHEN 'manager' THEN 0 WHEN 'member' THEN 1 ELSE 2 END,lower(u.name),m.user_id`,
    [projectId],
  );
  return r.rows.map(member);
}
// The actor's current rights are checked before the idempotency record: a replay of an earlier
// command returns its stored result only to someone who could run it now.
export async function updateMember(actor: Actor, projectId: string, userId: string, input: UpdateMember) {
  return transaction(async (c) => {
    const version = await lockProject(c, actor.organizationId, projectId);
    await requireProject(actor, projectId, "manage_members", c);
    return idempotent(
      c,
      actor,
      "member.update",
      input.commandId,
      { projectId, userId, ...input },
      MemberSchema,
      async () => {
        const rows = await members(c, projectId);
        const target = rows.find((r) => r.user_id === userId);
        if (!target) throw new DomainError("not_found", 404, "Участник не найден");
        assertVersion(target.version, input.expectedVersion);
        const next = nextMembership(target, input.payload, target.profile_position);
        assertManagerRemains(
          { role: target.role, active: target.enabled },
          next.role,
          activeManagers(rows, userId),
        );
        await c.query(
          "UPDATE project_members SET role=$3,granted=$4,denied=$5,position=$6,version=version+1 WHERE project_id=$1 AND user_id=$2",
          [projectId, userId, next.role, next.granted, next.denied, next.position],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "project.member_changed",
          objectType: "project",
          objectId: projectId,
          targetUserId: userId,
          correlationId: input.commandId,
        });
        await membersChanged(c, actor, projectId, version, input.commandId);
        const updated = await c.query<MemberRow>(
          `SELECT ${memberColumns} FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND m.user_id=$2`,
          [projectId, userId],
        );
        return member(updated.rows[0]!);
      },
    );
  });
}
const Removed = z.strictObject({ projectId: Id, userId: Id, removed: z.literal(true) });
// Anyone may leave a project; removing someone else needs manage_members. Either way the last
// active manager stays.
export async function removeMember(actor: Actor, projectId: string, userId: string, input: RemoveMember) {
  return transaction(async (c) => {
    const version = await lockProject(c, actor.organizationId, projectId);
    const self = userId === actor.id;
    if (!self) await requireProject(actor, projectId, "manage_members", c);
    return idempotent(
      c,
      actor,
      "member.remove",
      input.commandId,
      { projectId, userId, ...input },
      Removed,
      async () => {
        if (self) {
          // Leaving needs only an active membership, whatever the role.
          if (
            !(
              await c.query("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2", [
                projectId,
                userId,
              ])
            ).rowCount
          )
            throw new DomainError("not_found", 404, "Объект не найден");
        }
        const rows = await members(c, projectId);
        const target = rows.find((r) => r.user_id === userId);
        if (!target) throw new DomainError("not_found", 404, "Участник не найден");
        assertVersion(target.version, input.expectedVersion);
        assertManagerRemains(
          { role: target.role, active: target.enabled },
          null,
          activeManagers(rows, userId),
        );
        await c.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [projectId, userId]);
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: self ? "project.member_left" : "project.member_removed",
          objectType: "project",
          objectId: projectId,
          targetUserId: userId,
          correlationId: input.commandId,
        });
        await membersChanged(c, actor, projectId, version, input.commandId);
        return { projectId, userId, removed: true as const };
      },
    );
  });
}
// Administrators see which projects have no active manager — by ID only: no names, members or content.
export async function listUnmanagedProjects(actor: Actor) {
  requireAdministrator(actor.globalRole);
  const r = await pool.query<{ id: string }>(
    "SELECT p.id FROM projects p WHERE p.organization_id=$1 AND p.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=p.id AND m.role='manager' AND u.enabled) ORDER BY p.created_at,p.id LIMIT 500",
    [actor.organizationId],
  );
  return r.rows.map((row) => UnmanagedProjectSchema.parse({ projectId: row.id }));
}
const Assigned = z.strictObject({ projectId: Id, userId: Id, role: z.literal("manager") });
// Without break-glass: the administrator names a person (from the account list) who must already be
// an active member; the administrator gets no membership and no access to the project.
export async function assignManager(actor: Actor, projectId: string, input: AssignManager) {
  requireAdministrator(actor.globalRole);
  return transaction(async (c) => {
    const version = await lockProject(c, actor.organizationId, projectId);
    // The role as it is now: a demotion that committed while this command waited applies.
    requireAdministrator((await lockActor(c, actor)).globalRole);
    return idempotent(
      c,
      actor,
      "project.assign_manager",
      input.commandId,
      { projectId, ...input },
      Assigned,
      async () => {
        const rows = await members(c, projectId);
        if (rows.some((r) => r.role === "manager" && r.enabled))
          throw new DomainError("conflict", 409, "В проекте есть активный руководитель");
        const target = rows.find((r) => r.user_id === input.payload.userId);
        if (!target || target.role !== "member" || !target.enabled)
          throw new DomainError(
            "conflict",
            409,
            "Руководителем назначают только активного участника проекта",
          );
        await c.query(
          "UPDATE project_members SET role='manager',granted='{}',denied='{}',version=version+1 WHERE project_id=$1 AND user_id=$2",
          [projectId, target.user_id],
        );
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "project.manager_assigned",
          objectType: "project",
          objectId: projectId,
          targetUserId: target.user_id,
          correlationId: input.commandId,
          reason: input.payload.reason,
        });
        await membersChanged(c, actor, projectId, version, input.commandId);
        return { projectId, userId: target.user_id, role: "manager" as const };
      },
    );
  });
}
