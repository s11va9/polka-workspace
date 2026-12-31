import { test, expect, afterAll, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import * as Y from "yjs";
import { pool, transaction, type PoolClient } from "@polka/db";
import {
  loadDocument,
  compactDocument,
  currentSequence,
  lockDocument,
  ensureAppendCapacity,
} from "@polka/document-storage";
import { captureDocumentAnchor, documentAnchorContext, resolveDocumentAnchor } from "@polka/document-model";
import { DocumentCommentListSchema } from "@polka/contracts";
import { compactDocuments } from "../../../apps/worker/src/documents.js";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  collab,
  persisted,
  waitFor,
  durable,
  insertDocumentProbe,
  FIXTURES,
} from "../../helpers.js";
afterAll(() => pool.end());
const force = { minUpdates: 1, minBytes: 0 };
const compact = (id: string) => transaction((c) => compactDocument(c, id, force));
const text = (doc: Y.Doc) => (doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
const flush = async (client: ReturnType<typeof collab>, stage = "flush") => {
  try {
    await waitFor(async () => !client.provider.hasUnsyncedChanges);
    await durable(client.provider);
  } catch (cause) {
    throw new Error("F025 " + stage, { cause });
  }
};
const offline = async (client: ReturnType<typeof collab>) => {
  client.provider.disconnect();
  await waitFor(async () => client.provider.configuration.websocketProvider.status === "disconnected");
};
const list = async (jwt: string, id: string) =>
  DocumentCommentListSchema.parse(await (await request(`/api/v1/pages/${id}/comments`, jwt)).json());
async function append(c: PoolClient, id: string, data: Uint8Array) {
  return (
    await c.query<{ seq: string }>(
      "INSERT INTO document_updates(document_id,data,checksum) VALUES($1,$2,$3) RETURNING seq::text",
      [id, Buffer.from(data), createHash("sha256").update(data).digest("hex")],
    )
  ).rows[0]!.seq;
}
async function seed(id: string, value: string) {
  const doc = new Y.Doc();
  insertDocumentProbe(doc, value);
  try {
    await transaction(async (c) => {
      await lockDocument(c, id);
      await append(c, id, Y.encodeStateAsUpdate(doc));
    });
  } finally {
    doc.destroy();
  }
}
async function effectCount(id: string) {
  return (
    await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM audit_log WHERE object_id=$1 AND action='page.content_changed'",
      [id],
    )
  ).rows[0]!.n;
}

test("offline CRDT edits merge after pruning; durable seq, named versions, active anchor and replay effects survive", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    alice = collab(jwt, f.pageId),
    bob = collab(await token("bob"), f.pageId);
  try {
    await waitFor(async () => alice.provider.isSynced && bob.provider.isSynced);
    insertDocumentProbe(alice.document, "prefix решение suffix");
    await flush(alice);
    await waitFor(async () => bob.document.getXmlFragment("default").toString().includes("решение"));
    const doc = await persisted(f.pageId);
    const range = captureDocumentAnchor(documentAnchorContext(doc), 8, 15);
    doc.destroy();
    const made = await request(`/api/v1/pages/${f.pageId}/comments/commands`, jwt, "POST", {
      commandId: randomUUID(),
      payload: {
        action: "create",
        body: "Compaction fixture",
        expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
        start: Buffer.from(range.start).toString("base64"),
        end: Buffer.from(range.end).toString("base64"),
      },
    });
    expect(made.status).toBe(201);
    const thread = await made.json();
    const version = await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
      payload: { action: "snapshot", name: "Before physical compaction" },
    });
    expect(version.status).toBe(201);
    const namedVersion = await version.json();
    const immutable = (
      await pool.query("SELECT content,data,content_seq FROM document_snapshots WHERE page_id=$1", [f.pageId])
    ).rows;
    await offline(bob);
    text(bob.document).insert(0, "offline: ");
    text(alice.document).insert(0, "online: ");
    await flush(alice);
    const prior = (await list(jwt, f.pageId)).contentSeq;
    const result = await compact(f.pageId);
    expect(result?.seq).toBe(prior);
    expect(result!.pruned).toBeGreaterThan(0);
    await durable(alice.provider);
    expect((await list(jwt, f.pageId)).contentSeq).toBe(prior);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(0);
    expect(
      (
        await pool.query("SELECT content,data,content_seq FROM document_snapshots WHERE page_id=$1", [
          f.pageId,
        ])
      ).rows,
    ).toEqual(immutable);
    const row = (await pool.query("SELECT * FROM document_comment_threads WHERE id=$1", [thread.id])).rows[0];
    const checkpoint = await persisted(f.pageId);
    try {
      expect(
        resolveDocumentAnchor(documentAnchorContext(checkpoint), {
          schemaVersion: "2",
          start: row.anchor_start,
          end: row.anchor_end,
          blockId: row.block_id,
          fromOffset: row.from_offset,
          toOffset: row.to_offset,
        }),
      ).toMatchObject({ state: "anchored", text: "решение" });
    } finally {
      checkpoint.destroy();
    }
    await bob.provider.connect();
    await waitFor(
      async () => bob.provider.isAuthenticated && bob.provider.isSynced && !bob.provider.hasUnsyncedChanges,
    );
    await flush(bob, "rejoin");
    await waitFor(
      async () =>
        alice.document.getXmlFragment("default").toString() ===
        bob.document.getXmlFragment("default").toString(),
    );
    expect(text(alice.document).toString()).toContain("online: ");
    expect(text(alice.document).toString()).toContain("offline: ");
    expect(BigInt((await list(jwt, f.pageId)).contentSeq)).toBeGreaterThan(BigInt(prior));
    expect((await list(jwt, f.pageId)).threads[0]!.version).toBe(1);
    const effects = await effectCount(f.pageId);
    await offline(bob);
    await bob.provider.connect();
    await waitFor(async () => bob.provider.isAuthenticated && bob.provider.isSynced);
    await flush(bob, "replay-rejoin");
    expect(await effectCount(f.pageId)).toBe(effects);
    const restored = await persisted(f.pageId);
    try {
      expect(restored.getXmlFragment("default").toString()).toBe(
        alice.document.getXmlFragment("default").toString(),
      );
    } finally {
      restored.destroy();
    }
    const restore = await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
      payload: { action: "restore", snapshotId: namedVersion.snapshotId },
    });
    expect(restore.status).toBe(201);
    await waitFor(
      async () =>
        text(alice.document).toString() === "prefix решение suffix" &&
        text(bob.document).toString() === "prefix решение suffix",
    );
    const restoredCut = await compact(f.pageId);
    expect(restoredCut!.seq).toBe((await list(jwt, f.pageId)).contentSeq);
    expect((await list(jwt, f.pageId)).threads[0]!.anchor.state).toBe("anchored");
    // Restoring a prefix retains live selected structs. Deleting the selection really orphans
    // it; physical compaction and a later named restore must never resurrect that thread.
    const selected = text(alice.document);
    selected.delete(selected.toString().indexOf("решение"), 7);
    await flush(alice);
    expect((await list(jwt, f.pageId)).threads[0]!.anchor.state).toBe("orphaned");
    await compact(f.pageId);
    const orphanRestore = await request(`/api/v1/pages/${f.pageId}/versions/commands`, jwt, "POST", {
      commandId: randomUUID(),
      expectedContentSeq: (await list(jwt, f.pageId)).contentSeq,
      payload: { action: "restore", snapshotId: namedVersion.snapshotId },
    });
    expect(orphanRestore.status).toBe(201);
    await compact(f.pageId);
    expect((await list(jwt, f.pageId)).threads[0]!.anchor.state).toBe("orphaned");
  } finally {
    alice.close();
    bob.close();
    await dropScratchProject(f.projectId);
  }
});

test("a single-statement reader sees old complete state while compaction waits to commit; append serializes and keeps the tail", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]);
  let release!: () => void, ready!: () => void;
  const gate = new Promise<void>((r) => (release = r)),
    checkpointed = new Promise<void>((r) => (ready = r));
  await seed(f.pageId, "before");
  const compactor = transaction(async (c) => {
    const result = await compactDocument(c, f.pageId, force);
    ready();
    await gate;
    return result;
  });
  let appendJob: Promise<string> | undefined;
  try {
    await checkpointed;
    const old = await persisted(f.pageId);
    expect(text(old).toString()).toBe("before");
    old.destroy();
    let backend!: number, started!: () => void;
    const running = new Promise<void>((r) => (started = r));
    appendJob = transaction(async (c) => {
      backend = (await c.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      started();
      await lockDocument(c, f.pageId);
      const current = await loadDocument(c, f.pageId);
      try {
        const sv = Y.encodeStateVector(current.document);
        text(current.document).insert(0, "after: ");
        return append(c, f.pageId, Y.encodeStateAsUpdate(current.document, sv));
      } finally {
        current.document.destroy();
      }
    });
    await running;
    await waitFor(
      async () =>
        (await pool.query("SELECT wait_event FROM pg_stat_activity WHERE pid=$1", [backend])).rows[0]
          ?.wait_event === "advisory",
    );
    release();
    const cut = await compactor,
      newSeq = await appendJob;
    const current = await transaction((c) => loadDocument(c, f.pageId));
    try {
      expect(current.checkpointSeq).toBe(cut?.seq);
      expect(current.seq).toBe(newSeq);
      expect(current.tailUpdates).toBe(1);
      expect(text(current.document).toString()).toBe("after: before");
    } finally {
      current.document.destroy();
    }
  } finally {
    release();
    await Promise.allSettled([compactor, ...(appendJob ? [appendJob] : [])]);
    await dropScratchProject(f.projectId);
  }
});

test("checkpoint/prune faults roll back together; corrupt checkpoint fails closed before API snapshot creation", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]);
  const trigger = "polka_f025_" + f.pageId.replaceAll("-", "");
  try {
    await seed(f.pageId, "atomic");
    await pool.query(
      `CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF OLD.document_id='${f.pageId}'::uuid THEN RAISE EXCEPTION 'fixture prune rollback'; END IF; RETURN OLD; END$$; CREATE TRIGGER ${trigger} BEFORE DELETE ON document_updates FOR EACH ROW EXECUTE FUNCTION ${trigger}()`,
    );
    try {
      await expect(compact(f.pageId)).rejects.toThrow("fixture prune rollback");
    } finally {
      await pool.query(`DROP TRIGGER ${trigger} ON document_updates; DROP FUNCTION ${trigger}()`);
    }
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_checkpoints WHERE page_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(0);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [f.pageId]))
        .rows[0].n,
    ).toBe(1);
    const result = await compact(f.pageId);
    expect(result?.pruned).toBe(1);
    const valid = (await pool.query("SELECT checksum FROM document_checkpoints WHERE page_id=$1", [f.pageId]))
      .rows[0].checksum;
    await pool.query("UPDATE document_checkpoints SET checksum=$2 WHERE page_id=$1", [
      f.pageId,
      "0".repeat(64),
    ]);
    try {
      await expect(persisted(f.pageId)).rejects.toThrow("document_storage_checksum");
      expect(
        (
          await request(`/api/v1/pages/${f.pageId}/versions/commands`, await token(), "POST", {
            commandId: randomUUID(),
            expectedContentSeq: result!.seq,
            payload: { action: "snapshot", name: "Must fail" },
          })
        ).status,
      ).toBe(500);
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM document_snapshots WHERE page_id=$1", [f.pageId]))
          .rows[0].n,
      ).toBe(0);
    } finally {
      await pool.query("UPDATE document_checkpoints SET checksum=$2 WHERE page_id=$1", [f.pageId, valid]);
    }
    expect(await transaction((c) => currentSequence(c, f.pageId))).toBe(result?.seq);
    expect(await compact(f.pageId)).toBeNull();
  } finally {
    await dropScratchProject(f.projectId);
  }
});

test("full tails compact before the next write and legacy overflow recovers under the document lock", async () => {
  const project = await scratchProject([[FIXTURES.alice, "manager"]]);
  const source = new Y.Doc();
  const { pageId } = project;
  try {
    insertDocumentProbe(source, "start");
    const updates = [Buffer.from(Y.encodeStateAsUpdate(source))];
    for (let index = 0; index < 10000; index++) {
      const state = Y.encodeStateVector(source);
      text(source).insert(text(source).length, ".");
      updates.push(Buffer.from(Y.encodeStateAsUpdate(source, state)));
    }
    const insert = async (client: PoolClient, limit: number) => {
      await client.query(
        `INSERT INTO document_updates(document_id,data,checksum)
         SELECT $1,data,encode(sha256(data),'hex') FROM unnest($2::bytea[]) AS source(data)`,
        [pageId, updates.slice(0, limit)],
      );
    };
    vi.stubEnv("DOCUMENT_COMPACTION_ENABLED", "1");
    await transaction(async (client) => {
      await lockDocument(client, pageId);
      await insert(client, 10000);
      const tail = await loadDocument(client, pageId);
      tail.document.destroy();
      expect(tail.tailUpdates).toBe(10000);
      expect(await ensureAppendCapacity(client, pageId, tail, updates.at(-1)!.length)).toBe(true);
      await append(client, pageId, updates.at(-1)!);
      const next = await loadDocument(client, pageId);
      expect(next.tailUpdates).toBe(1);
      expect(text(next.document).toString()).toBe(text(source).toString());
      next.document.destroy();
      await client.query("DELETE FROM document_updates WHERE document_id=$1", [pageId]);
      await client.query("DELETE FROM document_checkpoints WHERE page_id=$1", [pageId]);
      await insert(client, 10001);
      await expect(loadDocument(client, pageId)).rejects.toThrow("document_tail_limit");
      expect((await compactDocument(client, pageId))?.pruned).toBe(10001);
    });
    const reopened = await transaction((client) => loadDocument(client, pageId));
    expect(text(reopened.document).toString()).toBe(text(source).toString());
    reopened.document.destroy();
  } finally {
    vi.unstubAllEnvs();
    source.destroy();
    await dropScratchProject(project.projectId);
  }
}, 30000);

test("the byte ceiling is inclusive and an oversized legacy update is never pruned", async () => {
  const { projectId, pageId } = await scratchProject([[FIXTURES.alice, "manager"]]);
  const maxBytes = 64 * 1024 * 1024;
  try {
    vi.stubEnv("DOCUMENT_COMPACTION_ENABLED", "0");
    await transaction(async (client) => {
      await lockDocument(client, pageId);
      const tail = { tailUpdates: 8, tailBytes: maxBytes - 256 };
      expect(await ensureAppendCapacity(client, pageId, tail, 256)).toBe(false);
      await expect(ensureAppendCapacity(client, pageId, tail, 257)).rejects.toThrow("document_tail_limit");
      // Simulate damaged historical data entirely in PostgreSQL. The read must refuse this
      // row on its size alone, before transferring it or attempting checksum/schema validation.
      await client.query(
        "INSERT INTO document_updates(document_id,data,checksum) VALUES($1,repeat('x',$2)::bytea,'invalid')",
        [pageId, maxBytes + 1],
      );
      await expect(loadDocument(client, pageId)).rejects.toThrow("document_tail_limit");
      await expect(compactDocument(client, pageId)).rejects.toThrow("document_update_limit");
      const remaining = await client.query("SELECT seq FROM document_updates WHERE document_id=$1", [pageId]);
      expect(remaining.rowCount).toBe(1);
    });
  } finally {
    vi.unstubAllEnvs();
    await dropScratchProject(projectId);
  }
});

test("worker thresholds compact only bounded candidates and atomically record system audit, keeping logical sequence", async () => {
  const f = await scratchProject([[FIXTURES.alice, "manager"]]),
    doc = new Y.Doc();
  try {
    const updates: { data: string; checksum: string }[] = [];
    insertDocumentProbe(doc, "worker");
    let data = Y.encodeStateAsUpdate(doc);
    updates.push({
      data: Buffer.from(data).toString("base64"),
      checksum: createHash("sha256").update(data).digest("hex"),
    });
    for (let i = 0; i < 200; i++) {
      const sv = Y.encodeStateVector(doc);
      text(doc).insert(0, ".");
      data = Y.encodeStateAsUpdate(doc, sv);
      updates.push({
        data: Buffer.from(data).toString("base64"),
        checksum: createHash("sha256").update(data).digest("hex"),
      });
    }
    await pool.query(
      "INSERT INTO document_updates(document_id,data,checksum) SELECT $1,decode(x.data,'base64'),x.checksum FROM jsonb_to_recordset($2::jsonb) AS x(data text,checksum text)",
      [f.pageId, JSON.stringify(updates)],
    );
    const seq = await transaction((c) => currentSequence(c, f.pageId));
    const result = await compactDocuments();
    expect(result.compacted).toBeGreaterThanOrEqual(1);
    expect(result.failed).toBe(0);
    expect(await transaction((c) => currentSequence(c, f.pageId))).toBe(seq);
    expect(
      (
        await pool.query(
          "SELECT actor_type,actor_id,reason FROM audit_log WHERE object_id=$1 AND action='page.content_compacted'",
          [f.pageId],
        )
      ).rows,
    ).toEqual([{ actor_type: "system", actor_id: null, reason: null }]);
    const current = await transaction((c) => loadDocument(c, f.pageId));
    try {
      expect(current.tailUpdates).toBe(0);
      expect(current.seq).toBe(seq);
      expect(text(current.document).toString()).toBe(text(doc).toString());
    } finally {
      current.document.destroy();
    }
    expect(
      (await pool.query("SELECT last_result FROM job_runs WHERE job='document_compaction'")).rows[0]
        .last_result.failed,
    ).toBe(0);
  } finally {
    doc.destroy();
    await dropScratchProject(f.projectId);
  }
});

test("revoked offline writer cannot publish its queued update after checkpoint pruning", async () => {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    jwt = await token(),
    alice = collab(jwt, f.pageId),
    bob = collab(await token("bob"), f.pageId);
  try {
    await waitFor(async () => alice.provider.isSynced && bob.provider.isSynced);
    insertDocumentProbe(alice.document, "authorized");
    await flush(alice);
    await waitFor(async () => bob.document.getXmlFragment("default").toString().includes("authorized"));
    await offline(bob);
    text(bob.document).insert(0, "revoked-offline: ");
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.projectId,
      FIXTURES.bob,
    ]);
    await compact(f.pageId);
    const failed = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("revoked reconnect accepted")), 10000);
      bob.provider.on("authenticationFailed", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await bob.provider.connect();
    await failed;
    text(alice.document).insert(0, "current: ");
    await flush(alice);
    const saved = await persisted(f.pageId);
    try {
      expect(text(saved).toString()).toBe("current: authorized");
      expect(saved.getXmlFragment("default").toString()).not.toContain("revoked-offline");
    } finally {
      saved.destroy();
    }
    expect(bob.document.getXmlFragment("default").toString()).not.toContain("current: ");
  } finally {
    alice.close();
    bob.close();
    await dropScratchProject(f.projectId);
  }
});
