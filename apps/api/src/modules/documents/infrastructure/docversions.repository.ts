import { loadDocument } from "@polka/document-storage";
import * as Y from "yjs";
import { documentJSON, legacyProbe, EDITOR_SCHEMA_VERSION } from "@polka/document-model";
import type { PoolClient } from "@polka/db";
import { DomainError } from "@polka/kernel";
export type SnapshotRow = {
  id: string;
  page_id: string;
  name: string;
  content_seq: string;
  schema_version: string;
  created_by: string;
  created_at: Date;
  reason: "manual" | "before_restore" | "restored";
  content: unknown;
};
export { lockDocument, currentSequence } from "@polka/document-storage";
export async function load(c: PoolClient, id: string) {
  return (await loadDocument(c, id)).document;
}
export async function capacity(c: PoolClient, id: string, extraBytes: number, extraCount: number) {
  const r = (
    await c.query<{ n: number; bytes: string }>(
      "SELECT count(*)::int AS n, coalesce(sum(octet_length(data)+pg_column_size(content)),0)::text AS bytes FROM document_snapshots WHERE page_id=$1",
      [id],
    )
  ).rows[0]!;
  if (r.n + extraCount > 1000 || Number(r.bytes) + extraBytes > 100 * 1024 * 1024)
    throw new DomainError("quota_exceeded", 409, "История страницы достигла лимита 100 МиБ или 1000 версий");
}
export async function snapshot(
  c: PoolClient,
  input: {
    id: string;
    organizationId: string;
    pageId: string;
    name: string;
    seq: string;
    actorId: string;
    reason: SnapshotRow["reason"];
  },
  doc: Y.Doc,
) {
  const json = documentJSON(doc, legacyProbe(doc));
  await c.query(
    "INSERT INTO document_snapshots(id,organization_id,page_id,name,content_seq,schema_version,created_by,reason,content,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
    [
      input.id,
      input.organizationId,
      input.pageId,
      input.name,
      input.seq,
      EDITOR_SCHEMA_VERSION,
      input.actorId,
      input.reason,
      JSON.stringify(json),
      Buffer.from(Y.encodeStateAsUpdate(doc)),
    ],
  );
}
export async function find(c: PoolClient, id: string, pageId: string) {
  return (
    await c.query<SnapshotRow>(
      "SELECT id,page_id,name,content_seq::text,schema_version,created_by,created_at,reason,content FROM document_snapshots WHERE id=$1 AND page_id=$2",
      [id, pageId],
    )
  ).rows[0];
}
export async function list(c: PoolClient, id: string, after?: SnapshotRow) {
  return (
    await c.query<SnapshotRow>(
      "SELECT id,page_id,name,content_seq::text,schema_version,created_by,created_at,reason FROM document_snapshots WHERE page_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51",
      [id, after?.created_at ?? null, after?.id ?? null],
    )
  ).rows;
}
