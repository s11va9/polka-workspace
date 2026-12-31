import { randomUUID } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  PersonProfileSchema,
  TeamContactsSchema,
  TeamSchema,
  ProjectTeamSchema,
  TeamResultSchema,
  type TeamCommand,
} from "@polka/contracts";
import { journal, lockActor, lockSession, readableProjects, requireProject } from "@polka/identity-port";
import { assertVersion, emit, idempotent } from "../../../commands.js";

function internal(actor: Actor) {
  if (actor.accountType !== "internal")
    throw new DomainError("forbidden", 403, "Команды доступны сотрудникам компании.");
}

const missing = () => new DomainError("not_found", 404, "Команда недоступна.");

// A group is independent of projects. It grants no permissions and has no project_id.
// Candidates are existing contacts, never an address book of the entire company.
const knownContact = `(
  EXISTS (SELECT 1 FROM project_members pm JOIN projects p ON p.id=pm.project_id
          WHERE pm.user_id=u.id AND pm.project_id=ANY($3::uuid[]) AND pm.role<>'guest'
            AND p.archived_at IS NULL AND p.organization_id=$2)
  OR EXISTS (SELECT 1 FROM team_members mine JOIN teams g ON g.id=mine.team_id
            JOIN team_members theirs ON theirs.team_id=g.id
            WHERE mine.user_id=$1 AND theirs.user_id=u.id AND g.organization_id=$2 AND g.archived_at IS NULL)
)`;

export async function teamContacts(actor: Actor, term: string) {
  return transaction(async (c) => {
    internal(await lockActor(c, actor));
    const ids = [...(await readableProjects(actor, c)).keys()];
    const result = await c.query(
      `SELECT u.id,u.name,u.position FROM users u WHERE u.organization_id=$2 AND u.enabled
         AND u.account_type='internal' AND u.id<>$1 AND ${knownContact}
         AND strpos(lower(u.name),lower($4))>0 ORDER BY lower(u.name),u.id LIMIT 51`,
      [actor.id, actor.organizationId, ids, term],
    );
    return TeamContactsSchema.parse({ contacts: result.rows.slice(0, 50), more: result.rows.length > 50 });
  });
}

export async function myTeams(actor: Actor) {
  return transaction(async (c) => {
    internal(await lockActor(c, actor));
    const result = await c.query(
      `SELECT g.id,g.name,g.owner_id AS "ownerId",g.version,
          json_agg(json_build_object('id',u.id,'name',u.name,'position',u.position)
          ORDER BY (u.id=g.owner_id) DESC,lower(u.name),u.id) AS members
       FROM team_members mine JOIN teams g ON g.id=mine.team_id
       JOIN team_members m ON m.team_id=g.id JOIN users u ON u.id=m.user_id
       WHERE mine.user_id=$1 AND g.organization_id=$2 AND g.archived_at IS NULL
          AND u.enabled AND u.account_type='internal'
       GROUP BY g.id ORDER BY lower(g.name),g.id`,
      [actor.id, actor.organizationId],
    );
    return result.rows.map((row) => TeamSchema.parse(row));
  });
}

// Project participants can see only the intersection, never the full roster or its size.
export async function projectTeams(actor: Actor, projectId: string) {
  return transaction(async (c) => {
    internal(await lockActor(c, actor));
    await requireProject(actor, projectId, "read", c);
    const result = await c.query(
      `SELECT g.id,g.name,array_agg(m.user_id ORDER BY m.user_id) AS "memberIds"
       FROM project_members pm JOIN team_members m ON m.user_id=pm.user_id
       JOIN teams g ON g.id=m.team_id JOIN users u ON u.id=m.user_id
       WHERE pm.project_id=$1 AND pm.role<>'guest' AND g.organization_id=$2 AND g.archived_at IS NULL
          AND u.enabled AND u.account_type='internal'
       GROUP BY g.id ORDER BY lower(g.name),g.id`,
      [projectId, actor.organizationId],
    );
    return result.rows.map((row) => ProjectTeamSchema.parse(row));
  });
}

export async function personProfile(actor: Actor, userId: string) {
  return transaction(async (c) => {
    const current = await lockActor(c, actor);
    const ids = [...(await readableProjects(current, c)).keys()];
    const result = await c.query(
      `SELECT u.id,u.name,u.position,
         ARRAY(SELECT project_id FROM project_members WHERE user_id=u.id AND project_id=ANY($4::uuid[])) AS "projectIds",
         ARRAY(SELECT json_build_object('id',g.id,'name',g.name)
               FROM teams g JOIN team_members me ON me.team_id=g.id JOIN team_members other ON other.team_id=g.id
               WHERE $5::boolean AND u.account_type='internal' AND g.organization_id=$2 AND g.archived_at IS NULL
                 AND me.user_id=$1 AND other.user_id=u.id ORDER BY lower(g.name),g.id) AS teams
         FROM users u WHERE u.id=$3 AND u.organization_id=$2 AND u.enabled`,
      [actor.id, actor.organizationId, userId, ids, current.accountType === "internal"],
    );
    const profile = result.rows[0] && PersonProfileSchema.parse(result.rows[0]);
    if (!profile || (actor.id !== userId && !profile.projectIds.length && !profile.teams.length))
      throw new DomainError("not_found", 404, "Профиль недоступен.");
    return profile;
  });
}

async function checkRoster(c: PoolClient, actor: Actor, people: string[]) {
  if (!people.includes(actor.id)) throw new DomainError("invalid", 400, "Создатель должен быть в команде.");
  const others = people.filter((id) => id !== actor.id);
  if (!others.length) return;
  const ids = [...(await readableProjects(actor, c)).keys()];
  const allowed = await c.query(
    `SELECT u.id FROM users u WHERE u.id=ANY($4::uuid[]) AND u.organization_id=$2
     AND u.enabled AND u.account_type='internal' AND ${knownContact} ORDER BY u.id FOR SHARE OF u`,
    [actor.id, actor.organizationId, ids, others],
  );
  if (allowed.rowCount !== others.length)
    throw new DomainError("not_found", 404, "Один из участников недоступен. Обновите список коллег.");
}

export async function changeTeam(actor: Actor, input: TeamCommand) {
  const cmd = input.payload;
  try {
    return await transaction(async (c) => {
      internal(await lockActor(c, actor));
      const key = cmd.action === "create" ? randomUUID() : cmd.teamId;
      const previous =
        cmd.action === "create"
          ? undefined
          : (
              await c.query<{
                owner_id: string;
                version: number;
                archived_at: Date | null;
              }>(
                "SELECT owner_id,version,archived_at FROM teams WHERE id=$1 AND organization_id=$2 FOR UPDATE",
                [key, actor.organizationId],
              )
            ).rows[0];
      if (
        cmd.action !== "create" &&
        (!previous || (cmd.action !== "leave" && previous.owner_id !== actor.id))
      )
        throw missing();
      // Receipts contain only the caller's opaque command target and version, never a roster.
      const result = await idempotent(
        c,
        actor,
        "team.change",
        input.commandId,
        input,
        TeamResultSchema,
        async () => {
          if (previous?.archived_at) throw missing();
          const old = previous
            ? (
                await c.query<{ user_id: string }>("SELECT user_id FROM team_members WHERE team_id=$1", [key])
              ).rows.map((r) => r.user_id)
            : [];
          if (cmd.action === "leave" && (!old.includes(actor.id) || previous?.owner_id === actor.id))
            throw missing();
          if (cmd.action !== "create") assertVersion(previous!.version, cmd.expectedVersion);
          const members =
            cmd.action === "leave"
              ? old.filter((id) => id !== actor.id)
              : cmd.action === "archive"
                ? []
                : cmd.memberIds;
          if (cmd.action === "create" || cmd.action === "update") await checkRoster(c, actor, members);
          const version = (previous?.version ?? 0) + 1;
          if (cmd.action === "create") {
            await c.query("INSERT INTO teams(id,organization_id,owner_id,name) VALUES($1,$2,$3,$4)", [
              key,
              actor.organizationId,
              actor.id,
              cmd.name,
            ]);
          } else {
            await c.query(
              `UPDATE teams SET name=coalesce($2,name),version=version+1,
            archived_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE id=$1`,
              [key, cmd.action === "update" ? cmd.name : null, cmd.action === "archive"],
            );
          }
          await c.query("DELETE FROM team_members WHERE team_id=$1 AND NOT(user_id=ANY($2::uuid[]))", [
            key,
            members,
          ]);
          await c.query(
            `INSERT INTO team_members(team_id,organization_id,user_id)
                       SELECT $1,$2,id FROM unnest($3::uuid[]) a(id) ON CONFLICT DO NOTHING`,
            [key, actor.organizationId, members],
          );
          await journal(c, {
            actor,
            organizationId: actor.organizationId,
            action: "team." + cmd.action,
            objectType: "team",
            objectId: key,
            correlationId: input.commandId,
          });
          for (const userId of new Set([...old, ...members])) {
            await emit(
              c,
              actor,
              {
                eventType: "team.changed",
                scopeId: userId,
                aggregateId: key,
                aggregateVersion: version,
                payload: { userId },
              },
              input.commandId,
            );
          }
          return { teamId: key, version };
        },
      );
      await lockSession(c, actor);
      return result;
    });
  } catch (e) {
    if (e instanceof Error && "constraint" in e && e.constraint === "team_owner_name")
      throw new DomainError("conflict", 409, "У вас уже есть команда с таким названием.");
    throw e;
  }
}
