import { it, expect, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { passwordSession } from "../keycloak-admin.js";
import { pool } from "@polka/db";
import {
  token,
  waitFor,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  collab,
  durable,
  persisted,
  insertDocumentProbe,
} from "../helpers.js";
afterAll(() => pool.end());
it("converges five CRDT clients and recovers their committed content from PostgreSQL", async () => {
  const scratch = await scratchProject([[FIXTURES.alice, "manager"]]);
  const jwt = await token();
  const clients = Array.from({ length: 5 }, () => collab(jwt, scratch.pageId));
  const marker = "collab-" + randomUUID();
  try {
    await waitFor(async () => clients.every((c) => c.provider.isSynced));
    for (const [i, c] of clients.entries()) insertDocumentProbe(c.document, marker + "-" + i + ";");
    await waitFor(async () => clients.every((c) => !c.provider.hasUnsyncedChanges));
    await Promise.all(clients.map((c) => durable(c.provider)));
    await waitFor(
      async () => new Set(clients.map((c) => c.document.getXmlFragment("default").toString())).size === 1,
    );
    const recovered = await persisted(scratch.pageId);
    expect(recovered.getXmlFragment("default").toString()).toBe(
      clients[0]!.document.getXmlFragment("default").toString(),
    );
    for (let i = 0; i < 5; i++)
      expect(recovered.getXmlFragment("default").toString()).toContain(marker + "-" + i + ";");
    recovered.destroy();
  } finally {
    for (const c of clients) c.close();
    await dropScratchProject(scratch.projectId);
  }
});
it("rejects an authenticated actor who lacks page access", async () => {
  const c = collab(await token("eve"), FIXTURES.page);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Denial timed out")), 10000);
      c.provider.on("authenticationFailed", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    expect(c.provider.isSynced).toBe(false);
  } finally {
    c.close();
  }
});

it("stops a revoked document participant before broadcasting subsequent content", async () => {
  const scratch = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  const alice = collab(await token("alice"), scratch.pageId),
    bob = collab(await token("bob"), scratch.pageId);
  const marker = "revoked-" + randomUUID();
  try {
    await waitFor(async () => alice.provider.isSynced && bob.provider.isSynced);
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      scratch.projectId,
      FIXTURES.bob,
    ]);
    insertDocumentProbe(alice.document, marker);
    await waitFor(async () => !alice.provider.hasUnsyncedChanges);
    await durable(alice.provider);
    expect(bob.document.getXmlFragment("default").toString()).not.toContain(marker);
  } finally {
    alice.close();
    bob.close();
    await dropScratchProject(scratch.projectId);
  }
});

it("a committed session notice closes only that recipient session without requiring another message", async () => {
  const f = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  const first = await passwordSession("bob"),
    second = await passwordSession("bob");
  const alice = collab(await token(), f.pageId),
    old = collab(first.access, f.pageId),
    current = collab(second.access, f.pageId);
  try {
    expect(first.sid).not.toBe(second.sid);
    await waitFor(async () =>
      [alice, old, current].every((c) => c.provider.isAuthenticated && c.provider.isSynced),
    );
    await pool.query("INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour')", [
      first.sid,
    ]);
    await pool.query("SELECT pg_notify('polka_session_revoked',$1)", [first.sid]);
    await waitFor(async () => !old.provider.isAuthenticated);
    expect(current.provider.isAuthenticated).toBe(true);
    const marker = "fresh-session-" + randomUUID();
    insertDocumentProbe(alice.document, marker);
    await waitFor(async () => !alice.provider.hasUnsyncedChanges);
    await durable(alice.provider);
    await waitFor(async () => current.document.getXmlFragment("default").toString().includes(marker));
    expect(old.document.getXmlFragment("default").toString()).not.toContain(marker);
  } finally {
    alice.close();
    old.close();
    current.close();
    await dropScratchProject(f.projectId);
    await pool.query("DELETE FROM revoked_sessions WHERE sid=$1", [first.sid]);
  }
});
