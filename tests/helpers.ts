import { randomUUID } from "node:crypto";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import { TaskCardSchema, ProfileSchema } from "@polka/contracts";
import { pool, transaction } from "@polka/db";
import { loadDocument } from "@polka/document-storage";
import { FIXTURES } from "@polka/kernel";
import { totp } from "./totp.js";
import { TEST_CLIENT } from "./keycloak-admin.js";
export { FIXTURES };
type Role = "manager" | "member" | "guest";
type Rights = { granted?: string[]; denied?: string[] };
export const apiURL = process.env.API_URL ?? "http://api:3000";
export async function token(username = "alice") {
  await waitFor(() =>
    fetch(apiURL + "/health/ready")
      .then((r) => r.ok)
      .catch(() => false),
  );
  const url = process.env.TEST_OIDC_URL ?? "http://keycloak:8080/realms/polka-dev";
  const response = await fetch(url + "/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: TEST_CLIENT,
      username,
      password: process.env.POLKA_DEMO_PASSWORD ?? "",
      totp: totp(),
    }),
  });
  if (!response.ok) throw new Error("Fixture OIDC login failed: " + response.status);
  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}
export async function request(path: string, jwt: string, method = "GET", body?: unknown) {
  return fetch(apiURL + path, {
    method,
    headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
export async function create(jwt: string, title = "Тест " + randomUUID()) {
  const response = await request("/api/v1/tasks", jwt, "POST", {
    commandId: randomUUID(),
    payload: { projectId: FIXTURES.project, title },
  });
  if (response.status !== 201) throw new Error("Create failed: " + response.status);
  return TaskCardSchema.parse(await response.json());
}
export async function waitFor(check: () => Promise<boolean>, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Condition timed out");
}
export async function profile(jwt: string) {
  return ProfileSchema.parse(await (await request("/api/v1/me", jwt)).json());
}
// Tests that change memberships or document content work in their own project,
// so seed fixtures stay intact even when a run is killed halfway.
export async function scratchProject(
  members: [user: string, role: Role, rights?: Rights][],
  pageTitle = "Тест " + randomUUID(),
  db = pool,
) {
  const projectId = randomUUID(),
    pageId = randomUUID();
  await db.query("INSERT INTO projects(id,organization_id,name) VALUES($1,$2,$3)", [
    projectId,
    FIXTURES.organization,
    "Тест " + projectId,
  ]);
  for (const [user, role, rights] of members)
    await db.query(
      "INSERT INTO project_members(project_id,user_id,role,granted,denied) VALUES($1,$2,$3,$4,$5)",
      [projectId, user, role, rights?.granted ?? [], rights?.denied ?? []],
    );
  await db.query("INSERT INTO pages(id,organization_id,project_id,title) VALUES($1,$2,$3,$4)", [
    pageId,
    FIXTURES.organization,
    projectId,
    pageTitle,
  ]);
  return { projectId, pageId };
}
export async function dropScratchProject(projectId: string, db = pool) {
  // The notification worker may hold a membership while inserting a notification
  // for this project. In a deadlock PostgreSQL rolls back one entire transaction.
  // Retry only the disposable fixture cleanup, never the action under test.
  for (let attempt = 0; ; attempt++) {
    try {
      return await dropScratchProjectOnce(projectId, db);
    } catch (error) {
      if (attempt >= 2 || !(error instanceof Error) || !("code" in error) || error.code !== "40P01")
        throw error;
    }
  }
}
async function dropScratchProjectOnce(projectId: string, db: typeof pool) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    // A closing collaborative client may still persist its final update. Hold the parent rows
    // before deleting children so a late FK insert cannot land between the two DELETEs.
    // Pages come first: collaborative persistence holds its page and then takes the project FOR SHARE,
    // so locking the project first deadlocks with it.
    await client.query("SELECT id FROM pages WHERE project_id=$1 ORDER BY id FOR UPDATE", [projectId]);
    // Production commands lock the project before task/membership rows; cleanup follows that order.
    await client.query("SELECT id FROM projects WHERE id=$1 FOR UPDATE", [projectId]);
    const cloneIds = (
      await client.query<{ id: string }>(
        "SELECT id FROM file_clone_batches WHERE destination_project_id=$1 OR source_page_id IN (SELECT id FROM pages WHERE project_id=$1) OR page_id IN (SELECT id FROM pages WHERE project_id=$1)",
        [projectId],
      )
    ).rows.map((r) => r.id);
    await client.query("DELETE FROM document_template_clone_intents WHERE id=ANY($1::uuid[])", [cloneIds]);
    await client.query(
      "DELETE FROM file_clone_attempts WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=ANY($1::uuid[]))",
      [cloneIds],
    );
    await client.query("DELETE FROM file_clone_items WHERE batch_id=ANY($1::uuid[])", [cloneIds]);
    await client.query("DELETE FROM file_clone_batches WHERE id=ANY($1::uuid[])", [cloneIds]);
    await client.query(
      "DELETE FROM upload_operations WHERE upload_id IN (SELECT id FROM uploads WHERE project_id=$1 OR page_id IN (SELECT id FROM pages WHERE project_id=$1))",
      [projectId],
    );
    await client.query(
      "DELETE FROM uploads WHERE project_id=$1 OR page_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_templates WHERE page_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_comment_messages WHERE thread_id IN (SELECT id FROM document_comment_threads WHERE page_id IN (SELECT id FROM pages WHERE project_id=$1))",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_comment_threads WHERE page_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_snapshots WHERE page_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_updates WHERE document_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query(
      "DELETE FROM document_checkpoints WHERE page_id IN (SELECT id FROM pages WHERE project_id=$1)",
      [projectId],
    );
    await client.query("DELETE FROM pages WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM notifications WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM notification_mutes WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM tasks WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM task_field_definitions WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM task_field_schemas WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM project_members WHERE project_id=$1", [projectId]);
    await client.query("DELETE FROM projects WHERE id=$1", [projectId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function collab(jwt: string, page: string, schema: string | null = "2") {
  const document = new Y.Doc();
  const endpoint = new URL(process.env.COLLAB_URL ?? "ws://collab:1234");
  if (schema) endpoint.searchParams.set("editorSchema", schema);
  const provider = new HocuspocusProvider({
    url: endpoint.href,
    name: page,
    document,
    token: jwt,
  });
  return {
    document,
    provider,
    close() {
      provider.destroy();
      document.destroy();
    },
  };
}
// Resolves once the server confirms that every update sent so far is in PostgreSQL.
export async function durable(provider: HocuspocusProvider) {
  const id = randomUUID();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Durable acknowledgement timed out")), 10000);
    const listener = ({ payload }: { payload: string }) => {
      const m = JSON.parse(payload) as { id: string; type: string };
      if (m.type === "durable" && m.id === id) {
        clearTimeout(timer);
        provider.off("stateless", listener);
        resolve();
      }
    };
    provider.on("stateless", listener);
    provider.sendStateless(JSON.stringify({ type: "barrier", id }));
  });
}
export async function persisted(page: string) {
  return transaction(async (c) => (await loadDocument(c, page)).document);
}
// Global roles are read from the database on every request, so a fixture user can act as an
// administrator for one test and is restored afterwards even if the test fails.
export async function withGlobalRole<T>(user: string, role: "superuser" | "admin", run: () => Promise<T>) {
  await pool.query("UPDATE users SET global_role=$2 WHERE id=$1", [user, role]);
  try {
    return await run();
  } finally {
    await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [user]);
  }
}
export function command<T extends object>(payload: T, expectedVersion?: number) {
  return { commandId: randomUUID(), ...(expectedVersion === undefined ? {} : { expectedVersion }), payload };
}

// Exercise the real editor fragment; auxiliary test-only shared Y.Text is not production schema.
export function insertDocumentProbe(document: Y.Doc, text: string) {
  const paragraph = new Y.XmlElement("paragraph"),
    value = new Y.XmlText();
  paragraph.setAttribute("blockId", randomUUID());
  value.insert(0, text);
  paragraph.insert(0, [value]);
  document.getXmlFragment("default").insert(0, [paragraph]);
}
