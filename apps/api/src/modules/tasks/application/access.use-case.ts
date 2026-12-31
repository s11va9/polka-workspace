import type { PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { requireProject, requireActiveProject } from "../../identity/index.js";
import { assertTaskWritable } from "../domain/task.js";
import * as repo from "../infrastructure/task.repository.js";
// A source access port for task-owned children. Match board -> task lock order of canonical commands.
export async function taskAccess(
  c: PoolClient,
  actor: Actor,
  id: string,
  permission: "read" | "comment" | "attach" | "edit_fields",
) {
  let initial = await repo.findById(c, actor.organizationId, id);
  if (!initial) throw new DomainError("not_found", 404, "Задача не найдена");
  if (permission !== "read") {
    await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "polka:task-tree:" + initial.project_id,
    ]);
    initial = (await repo.findById(c, actor.organizationId, id))!;
    if (!initial) throw new DomainError("not_found", 404, "Задача не найдена");
  }
  const access = await (permission === "read" ? requireProject : requireActiveProject)(
    actor,
    initial.project_id,
    permission,
    c,
  );
  if (permission !== "read")
    await c.query("SELECT id FROM project_boards WHERE id=$1 FOR SHARE", [initial.board_id]);
  await c.query("SELECT id FROM tasks WHERE id=$1 FOR SHARE", [id]);
  const current = await repo.findById(c, actor.organizationId, id);
  if (!current) throw new DomainError("not_found", 404, "Задача не найдена");
  if (permission !== "read") assertTaskWritable(current);
  return {
    id: current.id,
    projectId: current.project_id,
    organizationId: current.organization_id,
    role: access.role,
    milestone: current.milestone,
  };
}

// A caller may compose scoped historical aggregates without importing the private Task schema.
// $1=actor.organizationId, $2=projectId; reuse only inside this guarded transaction.
export async function readableTaskSources(c: PoolClient, actor: Actor, projectId: string) {
  await requireProject(actor, projectId, "read", c);
  return repo.readableTaskSourcesSQL;
}
