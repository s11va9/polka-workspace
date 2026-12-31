import { afterAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { pool, type PoolClient } from "@polka/db";
import { TaskCardSchema, ProjectInvitationSchema } from "@polka/contracts";
import { request, token, FIXTURES, scratchProject, dropScratchProject, waitFor } from "../helpers.js";
import { admin, scratchAccount } from "../keycloak-admin.js";
import { commitWhileWaiting } from "./identity/locks.js";

afterAll(() => pool.end());

type Account = Awaited<ReturnType<typeof scratchAccount>>;
type Context = { projectId: string; jwt: string; commands: string[] };
const nextCommand = (context: Context) => {
  const commandId = randomUUID();
  context.commands.push(commandId);
  return commandId;
};
const sessionId = (jwt: string) => {
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString()) as { sid?: unknown };
  if (typeof claims.sid !== "string" || !claims.sid) throw new Error("Scratch session has no sid");
  return claims.sid;
};

// Only disposable scratch objects and this file's command IDs are removed.
async function withProject(run: (context: Context) => Promise<void>) {
  const jwt = await token();
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  const context: Context = { projectId: scratch.projectId, jwt, commands: [] };
  try {
    await run(context);
  } finally {
    const objects = await pool.query<{ id: string }>(
      "SELECT id FROM tasks WHERE project_id=$1 UNION ALL SELECT id FROM invitations WHERE project_id=$1",
      [context.projectId],
    );
    try {
      await dropScratchProject(context.projectId);
    } finally {
      await pool.query("DELETE FROM audit_events WHERE scope_id=$1", [context.projectId]);
      await pool.query("DELETE FROM audit_log WHERE object_id=ANY($1::uuid[])", [
        [context.projectId, ...objects.rows.map((row) => row.id)],
      ]);
      // The live worker may already have linked event_effects to these
      // immutable events. They expire with the disposable database.
      await pool.query("DELETE FROM idempotency_records WHERE command_id=ANY($1::uuid[])", [
        context.commands,
      ]);
    }
  }
}
async function withRecipient(run: (context: Context, recipient: Account) => Promise<void>) {
  const recipient = await scratchAccount();
  try {
    expect((await request("/api/v1/me", recipient.token)).status).toBe(200);
    await withProject((context) => run(context, recipient));
  } finally {
    try {
      await recipient.remove();
    } finally {
      await pool.query("DELETE FROM idempotency_records WHERE actor_id=$1", [recipient.id]);
      await pool.query("DELETE FROM audit_log WHERE actor_id=$1 OR target_user_id=$1", [recipient.id]);
      await pool.query("DELETE FROM audit_events WHERE actor_id=$1", [recipient.id]);
      await pool.query("DELETE FROM revoked_sessions WHERE sid=$1", [sessionId(recipient.token)]);
      await pool.query("DELETE FROM users WHERE id=$1", [recipient.id]);
    }
  }
}

// No mail outbox is seeded: the worker cannot add delivery audits during a lock assertion.
async function seedInvitation(context: Context, email: string) {
  const id = randomUUID();
  await pool.query(
    "INSERT INTO invitations(id,organization_id,project_id,inviter_id,email,role,state,created_at,expires_at) VALUES($1,$2,$3,$4,$5,'member','pending',now()-interval '2 minutes',now()+interval '1 day')",
    [id, FIXTURES.organization, context.projectId, FIXTURES.alice, email],
  );
  return id;
}
async function invitationSnapshot(context: Context, invitationId: string, userId: string) {
  const [invitation, membership, audit, commands, outbox] = await Promise.all([
    pool.query("SELECT to_jsonb(i) AS row FROM invitations i WHERE id=$1", [invitationId]),
    pool.query("SELECT to_jsonb(m) AS row FROM project_members m WHERE project_id=$1 AND user_id=$2", [
      context.projectId,
      userId,
    ]),
    pool.query("SELECT id,action,correlation_id FROM audit_log WHERE object_id=ANY($1::uuid[]) ORDER BY id", [
      [context.projectId, invitationId],
    ]),
    pool.query(
      "SELECT actor_id,command_type,command_id,fingerprint,result FROM idempotency_records WHERE command_id=ANY($1::uuid[]) ORDER BY command_id",
      [context.commands],
    ),
    pool.query("SELECT id,event FROM outbox_events WHERE scope_id=$1 ORDER BY id", [context.projectId]),
  ]);
  return {
    invitation: invitation.rows,
    membership: membership.rows,
    audit: audit.rows,
    commands: commands.rows,
    outbox: outbox.rows,
  };
}
async function realLogout(recipient: Account) {
  expect((await admin("/users/" + recipient.id + "/logout", { method: "POST" })).status).toBe(204);
  await waitFor(
    async () =>
      !!(await pool.query("SELECT 1 FROM revoked_sessions WHERE sid=$1", [sessionId(recipient.token)]))
        .rowCount,
    5000,
  );
}

// Like commitWhileWaiting, but with a real external logout between observed wait and release.
// A request failure is collected immediately; rollback releases the lock before cleanup awaits it.
async function whileLocked(
  lock: (client: PoolClient) => Promise<unknown>,
  send: () => Promise<Response>,
  duringWait: () => Promise<void>,
  expectedQuery: string,
) {
  const client = await pool.connect();
  let pending: Promise<Response> | undefined;
  try {
    await client.query("BEGIN");
    await lock(client);
    const holder = (await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
    pending = send();
    void pending.catch(() => undefined);
    await waitFor(async () => {
      const waiting = await pool.query<{ query: string }>(
        "SELECT query FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))",
        [holder],
      );
      return waiting.rows.some((row) => row.query.includes(expectedQuery));
    }, 5000);
    await duringWait();
    await client.query("COMMIT");
    return await pending;
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release();
    await pending?.catch(() => undefined);
  }
}

it.each(["accept", "decline"] as const)(
  "rejects %s after real logout while the invitation row is locked",
  async (decision) => {
    await withRecipient(async (context, recipient) => {
      const invitationId = await seedInvitation(context, recipient.email);
      const input = { commandId: nextCommand(context) };
      const before = await invitationSnapshot(context, invitationId, recipient.id);
      const response = await whileLocked(
        (client) => client.query("SELECT id FROM invitations WHERE id=$1 FOR UPDATE", [invitationId]),
        () => request("/api/v1/invitations/" + invitationId + "/" + decision, recipient.token, "POST", input),
        () => realLogout(recipient),
        "invitations",
      );
      expect(response.status).toBe(401);
      // session.revoked is an expected user audit; invitation/project writes must remain absent.
      expect(await invitationSnapshot(context, invitationId, recipient.id)).toEqual(before);
    });
  },
);

it("rejects stored accept replay after real logout while waiting for idempotency", async () => {
  await withRecipient(async (context, recipient) => {
    const invitationId = await seedInvitation(context, recipient.email);
    const input = { commandId: nextCommand(context) };
    const path = "/api/v1/invitations/" + invitationId + "/accept";
    expect((await request(path, recipient.token, "POST", input)).status).toBe(200);
    const before = await invitationSnapshot(context, invitationId, recipient.id);
    const response = await whileLocked(
      (client) =>
        client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
          recipient.id + ":invitation.accept:" + input.commandId,
        ]),
      () => request(path, recipient.token, "POST", input),
      () => realLogout(recipient),
      "pg_advisory_xact_lock",
    );
    expect(response.status).toBe(401);
    expect(await invitationSnapshot(context, invitationId, recipient.id)).toEqual(before);
  });
});

it.each(["declined", "expired"] as const)(
  "keeps a concurrent %s outcome when resend waits for the invitation",
  async (state) => {
    await withProject(async (context) => {
      const email = "s02-review-" + randomUUID() + "@polka.test";
      const invitationId = await seedInvitation(context, email);
      const commandId = nextCommand(context);
      const response = await commitWhileWaiting(
        (client) =>
          client.query(
            "UPDATE invitations SET state=$2,decided_by=$3,decided_at=now(),version=version+1,expires_at=CASE WHEN $2='expired' THEN now()-interval '1 second' ELSE expires_at END WHERE id=$1",
            [invitationId, state, state === "declined" ? FIXTURES.bob : null],
          ),
        () =>
          request("/api/v1/projects/" + context.projectId + "/invitations", context.jwt, "POST", {
            commandId,
            payload: { email, role: "member" },
          }),
      );
      expect(response.status).toBe(201);
      const replacement = ProjectInvitationSchema.parse(await response.json());
      expect(replacement.id).not.toBe(invitationId);
      const old = await pool.query<{ state: string; version: number; decided_by: string | null }>(
        "SELECT state,version,decided_by FROM invitations WHERE id=$1",
        [invitationId],
      );
      expect(old.rows).toEqual([
        { state, version: 2, decided_by: state === "declined" ? FIXTURES.bob : null },
      ]);
      expect(
        (
          await pool.query("SELECT 1 FROM audit_log WHERE object_id=$1 AND action='invitation.revoked'", [
            invitationId,
          ])
        ).rowCount,
      ).toBe(0);
    });
  },
);

async function taskSnapshot(context: Context, taskId: string) {
  const [tasks, followers, audit, history, outbox, commands] = await Promise.all([
    pool.query("SELECT to_jsonb(t) AS row FROM tasks t WHERE project_id=$1 ORDER BY id", [context.projectId]),
    pool.query("SELECT user_id,added_at FROM task_followers WHERE task_id=$1 ORDER BY user_id", [taskId]),
    pool.query("SELECT id,action,correlation_id FROM audit_log WHERE object_id=$1 ORDER BY id", [taskId]),
    pool.query("SELECT id,before_data,after_data FROM audit_events WHERE aggregate_id=$1 ORDER BY id", [
      taskId,
    ]),
    pool.query("SELECT id,event FROM outbox_events WHERE scope_id=$1 ORDER BY id", [context.projectId]),
    pool.query(
      "SELECT command_id,fingerprint,result FROM idempotency_records WHERE command_id=ANY($1::uuid[]) ORDER BY command_id",
      [context.commands],
    ),
  ]);
  return {
    tasks: tasks.rows,
    followers: followers.rows,
    audit: audit.rows,
    history: history.rows,
    outbox: outbox.rows,
    commands: commands.rows,
  };
}
async function createTask(context: Context) {
  const response = await request("/api/v1/tasks", context.jwt, "POST", {
    commandId: nextCommand(context),
    payload: { projectId: context.projectId, title: "S02 review " + randomUUID() },
  });
  expect(response.status).toBe(201);
  return TaskCardSchema.parse(await response.json());
}
it("refuses self follow and unfollow in an archived project without writes", async () => {
  await withProject(async (context) => {
    const task = await createTask(context);
    await pool.query("UPDATE projects SET archived_at=now() WHERE id=$1", [context.projectId]);
    for (const following of [false, true]) {
      const input = { commandId: nextCommand(context), payload: { userId: FIXTURES.alice, following } };
      const before = await taskSnapshot(context, task.id);
      expect(
        (await request("/api/v1/tasks/" + task.id + "/followers", context.jwt, "POST", input)).status,
      ).toBe(403);
      expect(await taskSnapshot(context, task.id)).toEqual(before);
    }
  });
});

it("rejects lone-surrogate link href on CREATE and PATCH before any task write", async () => {
  await withProject(async (context) => {
    const task = await createTask(context);
    const description = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Ссылка",
              marks: [{ type: "link", attrs: { href: "https://polka.test/" + String.fromCharCode(0xd800) } }],
            },
          ],
        },
      ],
    };
    const createInput = {
      commandId: nextCommand(context),
      payload: { projectId: context.projectId, title: "Invalid description", description },
    };
    const patchInput = {
      commandId: nextCommand(context),
      expectedVersion: task.version,
      payload: { title: "Must not replace title", description },
    };
    const before = await taskSnapshot(context, task.id);
    expect((await request("/api/v1/tasks", context.jwt, "POST", createInput)).status).toBe(400);
    expect((await request("/api/v1/tasks/" + task.id, context.jwt, "PATCH", patchInput)).status).toBe(400);
    expect(await taskSnapshot(context, task.id)).toEqual(before);
  });
});
