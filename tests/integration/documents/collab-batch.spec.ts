import { randomUUID } from "node:crypto";
import { afterAll, expect, test } from "vitest";
import { pool } from "@polka/db";
import {
  collab,
  dropScratchProject,
  durable,
  FIXTURES,
  insertDocumentProbe,
  persisted,
  scratchProject,
  token,
  waitFor,
} from "../../helpers.js";

afterAll(() => pool.end());

test("concurrent writers keep individual audits and the final index after rejecting a malformed peer", async () => {
  const alice = await token("alice");
  const bob = await token("bob");
  const project = await scratchProject([
    [FIXTURES.alice, "manager"],
    [FIXTURES.bob, "member"],
  ]);
  const first = collab(alice, project.pageId);
  const second = collab(bob, project.pageId);
  const invalid = collab(bob, project.pageId);
  const markers = [randomUUID(), randomUUID()] as const;
  try {
    await waitFor(async () => [first, second, invalid].every((peer) => peer.provider.isSynced));
    let disconnected = false;
    invalid.provider.on("close", () => {
      disconnected = true;
    });
    insertDocumentProbe(first.document, markers[0]);
    invalid.document.getMap("hidden").set("invalid", true);
    insertDocumentProbe(second.document, markers[1]);
    await waitFor(async () => disconnected);
    invalid.provider.disconnect();
    await waitFor(async () => !first.provider.hasUnsyncedChanges && !second.provider.hasUnsyncedChanges);
    await Promise.all([durable(first.provider), durable(second.provider)]);
    const saved = await persisted(project.pageId);
    try {
      expect(saved.share.has("hidden")).toBe(false);
      for (const marker of markers) expect(saved.getXmlFragment("default").toString()).toContain(marker);
    } finally {
      saved.destroy();
    }
    const rows = await pool.query<{ actor_id: string; seq: string; indexed: string; body: string }>(
      `SELECT changes.actor_id, changes.seq, page.search_content_seq AS indexed, page.search_body AS body
       FROM document_updates changes
       JOIN pages page ON page.id=changes.document_id
       JOIN outbox_events events ON events.event->>'aggregateId'=page.id::text
         AND events.event->>'eventType'='document.updated'
         AND events.event->>'aggregateVersion'=changes.seq::text
         AND events.event->>'actorId'=changes.actor_id::text
       JOIN audit_log audit ON audit.correlation_id::text=events.event->>'correlationId'
         AND audit.actor_id=changes.actor_id AND audit.action='page.content_changed'
         AND audit.object_id=page.id
       WHERE page.id=$1 ORDER BY changes.seq`,
      [project.pageId],
    );
    expect(rows.rows.map((row) => row.actor_id).sort()).toEqual([FIXTURES.alice, FIXTURES.bob].sort());
    const latest = rows.rows.at(-1)!;
    expect(latest.indexed).toBe(latest.seq);
    for (const marker of markers) expect(latest.body).toContain(marker);
  } finally {
    first.close();
    second.close();
    invalid.close();
    await dropScratchProject(project.projectId);
  }
});
