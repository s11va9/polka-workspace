// Bounded, restartable derived-text backfill. It never prints document text or credentials.
import { pool, transaction } from "@polka/db";
import {
  lockDocument,
  loadDocument,
  indexDocumentTextWithin,
  currentSequence,
} from "@polka/document-storage";
let count = 0;
try {
  while (true) {
    const ids = await pool.query<{ id: string }>(
      `SELECT p.id FROM pages p WHERE p.search_content_seq IS DISTINCT FROM
 greatest(coalesce((SELECT seq FROM document_checkpoints WHERE page_id=p.id),0),
 coalesce((SELECT max(seq) FROM document_updates WHERE document_id=p.id),0)) ORDER BY p.id LIMIT 25`,
    );
    if (!ids.rows.length) break;
    for (const { id } of ids.rows)
      await transaction(async (c) => {
        await lockDocument(c, id);
        const page = await c.query(
          "SELECT id FROM pages WHERE id=$1 AND search_content_seq IS DISTINCT FROM $2::bigint",
          [id, await currentSequence(c, id)],
        );
        if (!page.rowCount) return;
        const { document } = await loadDocument(c, id);
        try {
          await indexDocumentTextWithin(c, id, document);
          count++;
        } finally {
          document.destroy();
        }
      });
  }
  console.log(JSON.stringify({ indexed: count, remaining: 0 }));
} finally {
  await pool.end();
}
