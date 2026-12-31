import type { PoolClient } from "@polka/db";
import {
  documentAnchorContext,
  reconcileDocumentAnchor,
  resolveDocumentAnchor,
  type DocumentAnchor,
  type AnchorContext,
} from "@polka/document-model";
export type StoredAnchor = {
  id: string;
  anchor_start: Buffer;
  anchor_end: Buffer;
  block_id: string;
  from_offset: number;
  to_offset: number;
};
export function storedAnchor(row: StoredAnchor): DocumentAnchor {
  return {
    schemaVersion: "2",
    start: row.anchor_start,
    end: row.anchor_end,
    blockId: row.block_id,
    fromOffset: row.from_offset,
    toOffset: row.to_offset,
  };
}
// Call only after taking the document transaction lock and checking source ACL.
// Comment creation uses the same lock, so absence is stable until this transaction ends.
export async function hasDocumentCommentAnchors(c: PoolClient, pageId: string) {
  const result = await c.query(
    "SELECT 1 FROM document_comment_threads WHERE page_id=$1 AND anchor_state='anchored' AND deleted_at IS NULL LIMIT 1",
    [pageId],
  );
  return result.rows.length > 0;
}

// Internal public storage port: caller holds the document advisory lock and current source ACL.
// before must be an unchanged pre-update copy. Runs in the SAME transaction as durable content.
export async function rebaseDocumentComments(
  c: PoolClient,
  pageId: string,
  before: AnchorContext["document"],
  after: AnchorContext["document"],
  seq: string,
) {
  const rows = (
    await c.query<StoredAnchor>(
      "SELECT id,anchor_start,anchor_end,block_id,from_offset,to_offset FROM document_comment_threads WHERE page_id=$1 AND anchor_state='anchored' AND deleted_at IS NULL ORDER BY id LIMIT 1001 FOR UPDATE",
      [pageId],
    )
  ).rows;
  if (!rows.length) return;
  if (rows.length > 1000) throw new Error("document_comment_limit");
  const prior = documentAnchorContext(before),
    current = documentAnchorContext(after);
  const next = rows.map((row) => {
    const anchor = reconcileDocumentAnchor(prior, current, storedAnchor(row));
    return {
      id: row.id,
      state: anchor ? "anchored" : "orphaned",
      start: anchor ? Buffer.from(anchor.start).toString("base64") : null,
      end: anchor ? Buffer.from(anchor.end).toString("base64") : null,
      block_id: anchor?.blockId ?? null,
      from_offset: anchor?.fromOffset ?? null,
      to_offset: anchor?.toOffset ?? null,
    };
  });
  await c.query(
    `UPDATE document_comment_threads t SET anchor_state=n.state,anchor_start=decode(n.start,'base64'),anchor_end=decode(n."end",'base64'),block_id=n.block_id,from_offset=n.from_offset,to_offset=n.to_offset,anchor_seq=$3
 FROM jsonb_to_recordset($2::jsonb) AS n(id uuid,state text,start text,"end" text,block_id uuid,from_offset integer,to_offset integer)
 WHERE t.id=n.id AND t.page_id=$1 AND t.anchor_state='anchored' AND t.deleted_at IS NULL`,
    [pageId, JSON.stringify(next), seq],
  );
}

// Caller holds the same document transaction lock as append/restore. Fail closed on
// corrupt active anchors before pruning; orphaned/deleted rows remain untouched.
export async function assertDocumentCommentAnchorsEquivalent(
  c: PoolClient,
  pageId: string,
  before: AnchorContext["document"],
  after: AnchorContext["document"],
) {
  const rows = (
    await c.query<StoredAnchor>(
      "SELECT id,anchor_start,anchor_end,block_id,from_offset,to_offset FROM document_comment_threads WHERE page_id=$1 AND anchor_state='anchored' AND deleted_at IS NULL ORDER BY id LIMIT 1001 FOR UPDATE",
      [pageId],
    )
  ).rows;
  if (rows.length > 1000) throw new Error("document_comment_limit");
  if (!rows.length) return;
  const prior = documentAnchorContext(before),
    current = documentAnchorContext(after);
  for (const row of rows) {
    const a = resolveDocumentAnchor(prior, storedAnchor(row));
    const b = resolveDocumentAnchor(current, storedAnchor(row));
    if (a.state !== "anchored" || JSON.stringify(a) !== JSON.stringify(b))
      throw new Error("document_checkpoint_anchor");
  }
}
