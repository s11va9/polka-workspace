import { createHash } from "node:crypto";
import * as Y from "yjs";
import type { PoolClient } from "@polka/db";
import {
  documentJSON,
  legacyProbe,
  EDITOR_SCHEMA_VERSION,
  supportedDocumentSchema,
} from "@polka/document-model";
import { assertDocumentCommentAnchorsEquivalent } from "@polka/document-comments";

export const COMPACTION_MIN_UPDATES = 200;
export const COMPACTION_MIN_BYTES = 256 * 1024;
const MAX_TAIL_UPDATES = 10000,
  MAX_TAIL_BYTES = 64 * 1024 * 1024;
const checksum = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
// Internal storage port. Callers authorize the current source; all mutations use this lock
// in their transaction. No network or user-visible command is exposed by this package.
export async function lockDocument(c: PoolClient, id: string) {
  // Match PostgreSQL's UUID equality even when the API and websocket use different case.
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,0))", [id]);
}
export async function currentSequence(c: PoolClient, id: string) {
  return (
    await c.query<{ seq: string }>(
      `SELECT greatest(coalesce((SELECT seq FROM document_checkpoints WHERE page_id=$1),0),
      coalesce((SELECT max(seq) FROM document_updates WHERE document_id=$1),0))::text AS seq`,
      [id],
    )
  ).rows[0]!.seq;
}
export async function currentSequences(client: PoolClient, ids: string[]) {
  const result = await client.query<{ id: string; seq: string }>(
    `SELECT source.id, greatest(coalesce((SELECT seq FROM document_checkpoints WHERE page_id=source.id),0),
      coalesce((SELECT max(seq) FROM document_updates WHERE document_id=source.id),0))::text AS seq
      FROM unnest($1::uuid[]) AS source(id)`,
    [ids],
  );
  return new Map(result.rows.map((row) => [row.id, row.seq]));
}
type UpdateRow = {
  checkpoint: boolean;
  seq: string;
  data: Buffer | null;
  checksum: string;
  schema_version: string | null;
};
function applyStoredUpdate(document: Y.Doc, row: UpdateRow) {
  if (!row.data) throw new Error("document_tail_limit");
  if (row.checkpoint && (!row.schema_version || !supportedDocumentSchema(row.schema_version)))
    throw new Error("document_checkpoint_schema");
  if (checksum(row.data) !== row.checksum) throw new Error("document_storage_checksum");
  Y.applyUpdate(document, row.data);
}
export async function loadDocument(c: PoolClient, id: string) {
  // ONE statement snapshot: a compactor cannot prune a tail between two separate reads.
  const rows = (
    await c.query<UpdateRow>(
      `WITH checkpoint AS MATERIALIZED (
      SELECT seq,data,checksum,schema_version FROM document_checkpoints WHERE page_id=$1
    ), bounded AS (
      SELECT seq,checksum,data FROM document_updates
      WHERE document_id=$1 AND seq>coalesce((SELECT seq FROM checkpoint),0)
      ORDER BY seq LIMIT 10001
    ), tail AS (
      SELECT seq,checksum,
        CASE WHEN sum(octet_length(data)) OVER (ORDER BY seq ROWS UNBOUNDED PRECEDING)<=$2
          THEN data END AS data
      FROM bounded
    )
    SELECT checkpoint,seq::text,data,checksum,schema_version FROM (
      SELECT true AS checkpoint,seq,data,checksum,schema_version FROM checkpoint
      UNION ALL SELECT false,seq,data,checksum,NULL::text FROM tail
    ) AS combined ORDER BY combined.checkpoint DESC,combined.seq`,
      [id, MAX_TAIL_BYTES],
    )
  ).rows;
  const document = new Y.Doc();
  let seq = "0",
    checkpointSeq = "0",
    tailUpdates = 0,
    tailBytes = 0;
  try {
    for (const row of rows) {
      // SQL withholds payloads beyond the bound, before pg buffers the result in Node.
      if (!row.data) throw new Error("document_tail_limit");
      if (row.checkpoint) {
        checkpointSeq = row.seq;
      } else {
        tailUpdates++;
        tailBytes += row.data.byteLength;
        if (tailUpdates > MAX_TAIL_UPDATES || tailBytes > MAX_TAIL_BYTES)
          throw new Error("document_tail_limit");
      }
      applyStoredUpdate(document, row);
      seq = row.seq;
    }
    const initialJSON = documentJSON(document, legacyProbe(document));
    return { document, seq, checkpointSeq, tailUpdates, tailBytes, initialJSON };
  } catch (error) {
    document.destroy();
    throw error;
  }
}
async function loadForCompaction(client: PoolClient, id: string) {
  try {
    return await loadDocument(client, id);
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "document_tail_limit") throw error;
  }
  const document = new Y.Doc();
  try {
    const checkpoint = (
      await client.query<UpdateRow>(
        "SELECT true AS checkpoint,seq,data,checksum,schema_version FROM document_checkpoints WHERE page_id=$1",
        [id],
      )
    ).rows[0];
    if (checkpoint) applyStoredUpdate(document, checkpoint);
    let seq = checkpoint?.seq ?? "0";
    let tailUpdates = 0;
    let tailBytes = 0;
    for (;;) {
      const batch = await client.query<UpdateRow>(
        `WITH batch AS (
           SELECT seq,checksum,data
           FROM document_updates WHERE document_id=$1 AND seq>$2 ORDER BY seq LIMIT 256
         )
         SELECT false AS checkpoint,seq,checksum,
           CASE WHEN sum(octet_length(data)) OVER (ORDER BY seq ROWS UNBOUNDED PRECEDING)<=$3
             THEN data END AS data
         FROM batch ORDER BY seq`,
        [id, seq, MAX_TAIL_BYTES],
      );
      if (!batch.rowCount) break;
      if (!batch.rows[0]!.data) throw new Error("document_update_limit");
      for (const row of batch.rows) {
        if (!row.data) break;
        applyStoredUpdate(document, row);
        seq = row.seq;
        tailUpdates++;
        tailBytes += row.data.length;
      }
      documentJSON(document, legacyProbe(document));
    }
    return { document, seq, tailUpdates, tailBytes };
  } catch (error) {
    document.destroy();
    throw error;
  }
}
export async function ensureAppendCapacity(
  client: PoolClient,
  id: string,
  tail: { tailUpdates: number; tailBytes: number },
  bytes: number,
) {
  if (tail.tailUpdates < MAX_TAIL_UPDATES && tail.tailBytes + bytes <= MAX_TAIL_BYTES) return false;
  if (bytes > MAX_TAIL_BYTES || process.env.DOCUMENT_COMPACTION_ENABLED !== "1")
    throw new Error("document_tail_limit");
  if (!(await compactDocument(client, id))) throw new Error("document_tail_limit");
  return true;
}
export async function compactDocument(
  c: PoolClient,
  id: string,
  thresholds: { minUpdates: number; minBytes: number } = {
    minUpdates: COMPACTION_MIN_UPDATES,
    minBytes: COMPACTION_MIN_BYTES,
  },
) {
  if (
    !Number.isSafeInteger(thresholds.minUpdates) ||
    thresholds.minUpdates < 1 ||
    !Number.isSafeInteger(thresholds.minBytes) ||
    thresholds.minBytes < 0
  )
    throw new Error("document_compaction_threshold");
  await lockDocument(c, id);
  const source = (
    await c.query<{ organization_id: string }>("SELECT organization_id FROM pages WHERE id=$1", [id])
  ).rows[0];
  if (!source) return null;
  const loaded = await loadForCompaction(c, id),
    roundtrip = new Y.Doc();
  try {
    if (
      !loaded.tailUpdates ||
      (loaded.tailUpdates < thresholds.minUpdates && loaded.tailBytes < thresholds.minBytes)
    )
      return null;
    const data = Y.encodeStateAsUpdate(loaded.document);
    Y.applyUpdate(roundtrip, data);
    const before = documentJSON(loaded.document, legacyProbe(loaded.document));
    const after = documentJSON(roundtrip, legacyProbe(roundtrip));
    if (
      !Y.equalSnapshots(Y.snapshot(loaded.document), Y.snapshot(roundtrip)) ||
      !Buffer.from(Y.encodeStateVector(loaded.document)).equals(
        Buffer.from(Y.encodeStateVector(roundtrip)),
      ) ||
      legacyProbe(loaded.document) !== legacyProbe(roundtrip) ||
      JSON.stringify(before) !== JSON.stringify(after)
    )
      throw new Error("document_checkpoint_roundtrip");
    // Physical maintenance must preserve existing positions, not rebase/resurrect them.
    await assertDocumentCommentAnchorsEquivalent(c, id, loaded.document, roundtrip);
    await c.query(
      `INSERT INTO document_checkpoints(page_id,organization_id,seq,data,checksum,schema_version)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(page_id) DO UPDATE
       SET seq=EXCLUDED.seq,data=EXCLUDED.data,checksum=EXCLUDED.checksum,
           schema_version=EXCLUDED.schema_version,created_at=now()`,
      [id, source.organization_id, loaded.seq, Buffer.from(data), checksum(data), EDITOR_SCHEMA_VERSION],
    );
    const pruned = await c.query("DELETE FROM document_updates WHERE document_id=$1 AND seq<=$2", [
      id,
      loaded.seq,
    ]);
    return {
      pageId: id,
      organizationId: source.organization_id,
      seq: loaded.seq,
      pruned: pruned.rowCount ?? 0,
      checkpointBytes: data.byteLength,
      tailBytes: loaded.tailBytes,
    };
  } finally {
    loaded.document.destroy();
    roundtrip.destroy();
  }
}

// Caller holds lockDocument and source authorization. Derive only rendered text, never attrs,
// embedded private relation titles, URLs or attachment metadata. Same transaction as durable content.
export async function indexDocumentTextWithin(
  c: PoolClient,
  id: string,
  document: Y.Doc,
  insertedSeq?: string,
) {
  const json = documentJSON(document, legacyProbe(document));
  const plain = (
    await c.query<{ body: string }>("SELECT polka_rich_plaintext($1::jsonb) AS body", [JSON.stringify(json)])
  ).rows[0]!.body;
  const characters = Array.from(plain);
  const parts: string[] = [];
  for (let start = 0; start < characters.length; start += 8192)
    parts.push(characters.slice(start, start + 8704).join(""));
  // The writer holds lockDocument and already has the sequence from INSERT ... RETURNING.
  // Reindexing without a new update must still consult both the checkpoint and the tail.
  const page = await c.query<{ project_id: string | null; owner_id: string | null }>(
    "UPDATE pages SET search_body=$2,search_content_seq=$3 WHERE id=$1 RETURNING project_id,owner_id",
    [id, plain, insertedSeq ?? (await currentSequence(c, id))],
  );
  if (!page.rows[0]) throw new Error("document_index_missing_page");
  await c.query("DELETE FROM page_search_chunks WHERE page_id=$1", [id]);
  if (parts.length)
    await c.query(
      "INSERT INTO page_search_chunks(page_id,ordinal,body) SELECT $1,ordinal-1,body FROM unnest($2::text[]) WITH ORDINALITY AS chunk(body,ordinal)",
      [id, parts],
    );
  return page.rows[0];
}
