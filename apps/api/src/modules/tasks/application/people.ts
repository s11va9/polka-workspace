import { pool, type PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";
import type { TaskPerson } from "@polka/contracts";
import { memberAccess, people } from "../../identity/index.js";
type Db = typeof pool | PoolClient;
// Names of the people on tasks and whether each can still read the project. Read without locks:
// this is what the card shows, not a check that guards a change. Inside a command everything goes
// through its own connection, never a second one from the pool.
export async function persons(db: Db, actor: Actor, projectId: string, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  const client = db === pool ? undefined : (db as PoolClient);
  const names = await people(actor.organizationId, unique, client);
  const access = await memberAccess(projectId, unique, client);
  return (id: string): TaskPerson => ({
    id,
    name: names.get(id) ?? "Удалённая учётная запись",
    active: access.get(id)?.capabilities.includes("read") ?? false,
  });
}
