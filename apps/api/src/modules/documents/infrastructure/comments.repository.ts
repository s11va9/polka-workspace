import type { PoolClient } from "@polka/db";
import type { StoredAnchor } from "@polka/document-comments";
export type ThreadRow = StoredAnchor & {
  page_id: string;
  created_by: string;
  version: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  deleted_at: Date | null;
  anchor_state: "anchored" | "orphaned";
  anchor_seq: string;
  created_at: Date;
  updated_at: Date;
};
export type MessageRow = {
  id: string;
  thread_id: string;
  author_id: string;
  body: string | null;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
};
export async function thread(c: PoolClient, page: string, id: string) {
  return (
    await c.query<ThreadRow>("SELECT * FROM document_comment_threads WHERE page_id=$1 AND id=$2", [page, id])
  ).rows[0];
}
export async function message(c: PoolClient, threadId: string, id: string) {
  return (
    await c.query<MessageRow>("SELECT * FROM document_comment_messages WHERE thread_id=$1 AND id=$2", [
      threadId,
      id,
    ])
  ).rows[0];
}
export async function first(c: PoolClient, threadId: string) {
  return (
    await c.query<MessageRow>(
      "SELECT * FROM document_comment_messages WHERE thread_id=$1 ORDER BY created_at,id LIMIT 1",
      [threadId],
    )
  ).rows[0]!;
}
export async function threads(c: PoolClient, page: string, after?: ThreadRow) {
  return (
    await c.query<ThreadRow>(
      "SELECT * FROM document_comment_threads WHERE page_id=$1 AND deleted_at IS NULL AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT 51",
      [page, after?.created_at ?? null, after?.id ?? null],
    )
  ).rows;
}
export async function messages(c: PoolClient, threadId: string, after?: MessageRow) {
  return (
    await c.query<MessageRow>(
      "SELECT * FROM document_comment_messages WHERE thread_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)>($2,$3::uuid)) ORDER BY created_at,id LIMIT 51",
      [threadId, after?.created_at ?? null, after?.id ?? null],
    )
  ).rows;
}

export async function firsts(c: PoolClient, ids: string[]) {
  return (
    await c.query<MessageRow>(
      "SELECT DISTINCT ON (thread_id) * FROM document_comment_messages WHERE thread_id=ANY($1::uuid[]) ORDER BY thread_id,created_at,id",
      [ids],
    )
  ).rows;
}
