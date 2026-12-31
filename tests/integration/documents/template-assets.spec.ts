import { test, expect, afterAll } from "vitest";
import { randomUUID, createHash } from "node:crypto";
import * as Y from "yjs";
import { pool } from "@polka/db";
import { TemplateCloneSchema, TemplateResultSchema, TemplateSchema } from "@polka/contracts";
import { replaceDocumentContent } from "@polka/document-model";
import {
  createS3Storage,
  createClamAvScanner,
  type StoragePort,
} from "../../../packages/file-storage/src/index.js";
import {
  processTemplateAsset,
  cleanupTemplateAssets,
} from "../../../packages/file-storage/src/application/template-assets.js";
import { token, request, scratchProject, dropScratchProject, FIXTURES } from "../../helpers.js";
const store = createS3Storage({
  ...process.env,
  S3_PUBLIC_ENDPOINT: process.env.S3_ENDPOINT ?? "http://minio:9000",
});
const scanner = createClamAvScanner({
  ...process.env,
  CLAMAV_HOST: process.env.CLAMAV_TEST_HOST ?? "file-clamav",
});
afterAll(async () => {
  store.close();
  await pool.end();
});
async function fixture() {
  const f = await scratchProject([
      [FIXTURES.alice, "manager"],
      [FIXTURES.bob, "member"],
    ]),
    g = await scratchProject([[FIXTURES.alice, "manager"]]);
  const jwt = await token(),
    bytes = Buffer.from("Содержимое исходного вложения\n"),
    keys: string[] = [];
  const id = randomUUID(),
    key = `${FIXTURES.organization}/pages/${f.pageId}/${id}`;
  const multipart = await store.create(key, "text/plain"),
    ticket = await store.ticket(key, multipart, bytes.length);
  const put = await fetch(ticket[0]!.url, { method: "PUT", body: bytes });
  expect(put.status).toBe(200);
  await store.complete(key, multipart, [{ partNumber: 1, etag: put.headers.get("etag")! }]);
  keys.push(key);
  const verdict = await scanner.scan(bytes);
  expect(verdict.clean).toBe(true);
  const sha = createHash("sha256").update(bytes).digest("hex");
  await pool.query(
    "INSERT INTO uploads(id,organization_id,page_id,actor_id,object_key,filename,content_type,size,expected_sha256,actual_sha256,scanner_engine,state) VALUES($1,$2,$3,$4,$5,'notes.txt','text/plain',$6,$7,$7,$8,'available')",
    [id, FIXTURES.organization, f.pageId, FIXTURES.alice, key, bytes.length, sha, verdict.engine],
  );
  const doc = new Y.Doc();
  replaceDocumentContent(doc, {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Шаблон с материалами" }] },
      { type: "fileBlock", attrs: { fileId: id, kind: "file" } },
    ],
  });
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  await pool.query("INSERT INTO document_updates(document_id,checksum,data,actor_id) VALUES($1,$2,$3,$4)", [
    f.pageId,
    createHash("sha256").update(update).digest("hex"),
    Buffer.from(update),
    FIXTURES.alice,
  ]);
  const seq = (
    await pool.query("SELECT max(seq)::text AS seq FROM document_updates WHERE document_id=$1", [f.pageId])
  ).rows[0].seq;
  const save = await request(`/api/v1/pages/${f.pageId}/templates`, jwt, "POST", {
    commandId: randomUUID(),
    expectedContentSeq: seq,
    payload: { name: "Файловая ревизия" },
  });
  expect(save.status).toBe(201);
  const template = TemplateResultSchema.parse(await save.json());
  const input = {
    commandId: randomUUID(),
    payload: {
      projectId: g.projectId,
      parentId: null,
      title: "Независимая копия",
      icon: "page",
      cover: "none",
    },
    template: { kind: "saved", id: template.id },
  };
  const start = async () => {
    const r = await request("/api/v1/pages/from-template", jwt, "POST", input);
    expect(r.status).toBe(201);
    return TemplateCloneSchema.parse(await r.json());
  };
  return {
    f,
    g,
    jwt,
    bytes,
    id,
    key,
    input,
    template,
    keys,
    start,
    async cleanup() {
      const objects = (
        await pool.query<{ object_key: string }>(
          "SELECT a.object_key FROM file_clone_attempts a JOIN file_clone_items i ON i.id=a.item_id JOIN file_clone_batches b ON b.id=i.batch_id WHERE b.source_page_id=$1 UNION SELECT object_key FROM uploads WHERE page_id IN (SELECT id FROM pages WHERE project_id=ANY($2::uuid[]))",
          [f.pageId, [f.projectId, g.projectId]],
        )
      ).rows;
      for (const o of objects) await store.remove(o.object_key);
      await dropScratchProject(g.projectId);
      await dropScratchProject(f.projectId);
    },
  };
}
const status = async (jwt: string, id: string) =>
  TemplateCloneSchema.parse(await (await request(`/api/v1/page-template-clones/${id}`, jwt)).json());
const resume = async (jwt: string, id: string) =>
  request(`/api/v1/page-template-clones/${id}/continue`, jwt, "POST", {});
async function processUntil(id: string, state: string, storePort = store, scan = scanner) {
  for (let i = 0; i < 10; i++) {
    if ((await pool.query("SELECT state FROM file_clone_batches WHERE id=$1", [id])).rows[0].state === state)
      return;
    await processTemplateAsset(storePort, scan);
  }
  throw new Error("clone_state_not_reached");
}
test("real MinIO/ClamAV clone remaps UUIDs, privately publishes once, rolls back audit failure and survives source revoke afterwards", async () => {
  const f = await fixture();
  try {
    const job = await f.start();
    expect(job.state).toBe("copying");
    expect(job.totalAssets).toBe(1);
    const card = TemplateSchema.parse(
      await (await request("/api/v1/page-templates/" + f.template.id, f.jwt)).json(),
    );
    expect(card.assetCount).toBe(1);
    expect(JSON.stringify(card)).not.toContain("source_key");
    expect((await request(`/api/v1/page-template-clones/${job.cloneId}`, await token("eve"))).status).toBe(
      404,
    );
    expect((await f.start()).cloneId).toBe(job.cloneId);
    const newId = (await pool.query("SELECT page_id FROM file_clone_batches WHERE id=$1", [job.cloneId]))
      .rows[0].page_id;
    expect((await request(`/api/v1/pages/${newId}`, f.jwt)).status).toBe(404);
    expect((await pool.query("SELECT id FROM uploads WHERE page_id=$1", [newId])).rowCount).toBe(0);
    await processUntil(job.cloneId, "ready");
    expect((await status(f.jwt, job.cloneId)).completedAssets).toBe(1);
    await pool.query(
      `CREATE FUNCTION polka_clone_audit_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.correlation_id='${f.input.commandId}'::uuid AND NEW.action='file.template_cloned' THEN RAISE EXCEPTION 'fixture rollback'; END IF; RETURN NEW; END $$; CREATE TRIGGER polka_clone_audit_fail BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION polka_clone_audit_fail()`,
    );
    try {
      expect((await resume(f.jwt, job.cloneId)).status).toBe(500);
      expect((await pool.query("SELECT id FROM pages WHERE id=$1", [newId])).rowCount).toBe(0);
      expect((await pool.query("SELECT id FROM uploads WHERE page_id=$1", [newId])).rowCount).toBe(0);
      expect((await status(f.jwt, job.cloneId)).state).toBe("ready");
    } finally {
      await pool.query(
        "DROP TRIGGER IF EXISTS polka_clone_audit_fail ON audit_log; DROP FUNCTION IF EXISTS polka_clone_audit_fail()",
      );
    }
    const responses = await Promise.all([resume(f.jwt, job.cloneId), resume(f.jwt, job.cloneId)]);
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    const results = await Promise.all(responses.map((r) => r.json()));
    expect(results[0]).toEqual(results[1]);
    const published = TemplateCloneSchema.parse(results[0]);
    expect(published.page?.id).toBe(newId);
    const row = (await pool.query("SELECT * FROM uploads WHERE page_id=$1", [newId])).rows[0];
    expect(row.id).not.toBe(f.id);
    expect(row.object_key).not.toBe(f.key);
    expect(row.state).toBe("available");
    expect(
      Buffer.from(await (await request(`/api/v1/uploads/${row.id}/content`, f.jwt)).arrayBuffer()),
    ).toEqual(f.bytes);
    expect((await request(`/api/v1/uploads/${row.id}/content`, await token("bob"))).status).toBe(404);
    const u = new Y.Doc();
    for (const r of (
      await pool.query("SELECT data FROM document_updates WHERE document_id=$1 ORDER BY seq", [newId])
    ).rows)
      Y.applyUpdate(u, r.data);
    expect(u.getXmlFragment("default").toString()).toContain(row.id);
    expect(u.getXmlFragment("default").toString()).not.toContain(f.id);
    u.destroy();
    await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
      f.f.projectId,
      FIXTURES.alice,
    ]);
    expect((await status(f.jwt, job.cloneId)).state).toBe("published");
    expect((await f.start()).page?.id).toBe(newId);
    expect((await request(`/api/v1/uploads/${row.id}/content`, f.jwt)).status).toBe(200);
  } finally {
    await f.cleanup();
  }
});
test("scanner outage stays private; crashed copy retries with a fresh key, and cancelled jobs clean old attempts", async () => {
  const f = await fixture();
  try {
    const job = await f.start();
    const dead = createClamAvScanner({ ...process.env, CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: "1" });
    await processTemplateAsset(store, dead);
    expect((await status(f.jwt, job.cloneId)).state).toBe("copying");
    let attempts = (
      await pool.query(
        "SELECT a.* FROM file_clone_attempts a JOIN file_clone_items i ON i.id=a.item_id WHERE i.batch_id=$1",
        [job.cloneId],
      )
    ).rows;
    expect(attempts).toHaveLength(1);
    expect(await store.head(attempts[0].object_key)).not.toBeNull();
    await pool.query(
      "UPDATE file_clone_items SET retry_at=NULL,lease_token=$2,lease_until=now()-interval '1 second',state='copying' WHERE batch_id=$1",
      [job.cloneId, attempts[0].token],
    );
    await processUntil(job.cloneId, "ready");
    attempts = (
      await pool.query(
        "SELECT a.* FROM file_clone_attempts a JOIN file_clone_items i ON i.id=a.item_id WHERE i.batch_id=$1 ORDER BY a.created_at",
        [job.cloneId],
      )
    ).rows;
    expect(attempts).toHaveLength(2);
    expect(attempts[0].object_key).not.toBe(attempts[1].object_key);
    await pool.query(
      "UPDATE file_clone_attempts SET cleanup_after=now() WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=$1)",
      [job.cloneId],
    );
    await cleanupTemplateAssets(store);
    expect(await store.head(attempts[0].object_key)).toBeNull();
    expect(await store.head(attempts[1].object_key)).not.toBeNull();
    const cancel = { commandId: randomUUID() },
      path = `/api/v1/page-template-clones/${job.cloneId}/cancel`;
    const a = await request(path, f.jwt, "POST", cancel);
    expect(a.status).toBe(201);
    expect(await (await request(path, f.jwt, "POST", cancel)).json()).toEqual(await a.json());
    expect((await resume(f.jwt, job.cloneId)).status).toBe(201);
    expect((await status(f.jwt, job.cloneId)).state).toBe("cancelled");
    await pool.query(
      "UPDATE file_clone_attempts SET cleanup_after=now() WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=$1)",
      [job.cloneId],
    );
    await cleanupTemplateAssets(store);
    expect(await store.head(attempts[1].object_key)).toBeNull();
  } finally {
    await f.cleanup();
  }
});
test("current source export and destination attach are checked before work and again after network I/O", async () => {
  const f = await fixture();
  try {
    const job = await f.start();
    let copied = false;
    const revoke: StoragePort = {
      ...store,
      copy: async (s, d) => {
        await store.copy(s, d);
        copied = true;
        await pool.query("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", [
          f.f.projectId,
          FIXTURES.alice,
        ]);
      },
    };
    await processTemplateAsset(revoke, scanner);
    expect(copied).toBe(true);
    expect(
      (await pool.query("SELECT state,error_code FROM file_clone_batches WHERE id=$1", [job.cloneId]))
        .rows[0],
    ).toEqual({ state: "failed", error_code: "access" });
    expect((await resume(f.jwt, job.cloneId)).status).toBe(404);
    expect(
      (
        await pool.query(
          "SELECT id FROM uploads WHERE page_id=(SELECT page_id FROM file_clone_batches WHERE id=$1)",
          [job.cloneId],
        )
      ).rowCount,
    ).toBe(0);
    await pool.query("INSERT INTO project_members(project_id,user_id,role) VALUES($1,$2,'manager')", [
      f.f.projectId,
      FIXTURES.alice,
    ]);
    const again = { ...f.input, commandId: randomUUID() };
    const start = await request("/api/v1/pages/from-template", f.jwt, "POST", again);
    expect(start.status).toBe(201);
    const second = TemplateCloneSchema.parse(await start.json());
    await pool.query(
      "UPDATE project_members SET role='member',denied=ARRAY['attach'] WHERE project_id=$1 AND user_id=$2",
      [f.g.projectId, FIXTURES.alice],
    );
    await processTemplateAsset(store, scanner);
    expect(
      (await pool.query("SELECT state,error_code FROM file_clone_batches WHERE id=$1", [second.cloneId]))
        .rows[0],
    ).toEqual({ state: "failed", error_code: "access" });
    expect(
      (
        await pool.query(
          "SELECT token FROM file_clone_attempts WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=$1)",
          [second.cloneId],
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    await f.cleanup();
  }
});
test("checksum tampering and malware reject the whole batch; cross-type command-ID reuse cannot create a second page", async () => {
  const f = await fixture();
  try {
    const job = await f.start();
    const corrupt: StoragePort = {
      ...store,
      bytes: async () => {
        const copy = Buffer.from(f.bytes);
        copy[copy.length - 1] = 32;
        return copy;
      },
    };
    await processTemplateAsset(corrupt, scanner);
    expect((await status(f.jwt, job.cloneId)).error).toBe("checksum");
    const builtin = { ...f.input, template: { kind: "builtin", key: "decision" } };
    expect((await request("/api/v1/pages/from-template", f.jwt, "POST", builtin)).status).toBe(409);
    const other = { ...f.input, commandId: randomUUID() };
    const r = await request("/api/v1/pages/from-template", f.jwt, "POST", other);
    expect(r.status).toBe(201);
    const second = TemplateCloneSchema.parse(await r.json());
    await processTemplateAsset(store, { scan: async () => ({ clean: false, engine: "fixture-malware" }) });
    expect((await status(f.jwt, second.cloneId)).error).toBe("malware");
    expect(
      (
        await pool.query("SELECT id FROM pages WHERE project_id=$1 AND title=$2", [
          f.g.projectId,
          f.input.payload.title,
        ])
      ).rowCount,
    ).toBe(0);
  } finally {
    await f.cleanup();
  }
});
test("expired execution authorization pauses until explicit resume; 24h expiry remains terminal", async () => {
  const f = await fixture();
  try {
    const job = await f.start();
    await pool.query("UPDATE file_clone_batches SET auth_expires_at=now()-interval '1 second' WHERE id=$1", [
      job.cloneId,
    ]);
    await processTemplateAsset(store, scanner);
    expect((await status(f.jwt, job.cloneId)).state).toBe("paused");
    expect(
      (
        await pool.query(
          "SELECT token FROM file_clone_attempts WHERE item_id IN (SELECT id FROM file_clone_items WHERE batch_id=$1)",
          [job.cloneId],
        )
      ).rowCount,
    ).toBe(0);
    expect(TemplateCloneSchema.parse(await (await resume(f.jwt, job.cloneId)).json()).state).toBe("copying");
    await processUntil(job.cloneId, "ready");
    await pool.query("UPDATE file_clone_batches SET expires_at=now()-interval '1 second' WHERE id=$1", [
      job.cloneId,
    ]);
    const expired = TemplateCloneSchema.parse(await (await resume(f.jwt, job.cloneId)).json());
    expect(expired.state).toBe("failed");
    expect(expired.error).toBe("expired");
    expect(
      (
        await pool.query(
          "SELECT id FROM pages WHERE id=(SELECT page_id FROM file_clone_batches WHERE id=$1)",
          [job.cloneId],
        )
      ).rowCount,
    ).toBe(0);
  } finally {
    await f.cleanup();
  }
});
