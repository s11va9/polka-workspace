import { pool, transaction } from "@polka/db";
import { compactDocument, COMPACTION_MIN_UPDATES, COMPACTION_MIN_BYTES } from "@polka/document-storage";
import { journal } from "@polka/identity-port";
import { SYSTEM_ACTOR } from "@polka/kernel";
export async function compactDocuments() {
  const candidates = (
    await pool.query<{ document_id: string }>(
      `SELECT u.document_id FROM document_updates u JOIN pages p ON p.id=u.document_id
     WHERE p.archived_at IS NULL GROUP BY u.document_id
     HAVING count(*) >= $1 OR sum(octet_length(u.data)) >= $2
     ORDER BY min(u.created_at),u.document_id LIMIT 10`,
      [COMPACTION_MIN_UPDATES, COMPACTION_MIN_BYTES],
    )
  ).rows;
  let compacted = 0,
    pruned = 0,
    failed = 0;
  for (const row of candidates) {
    try {
      const result = await transaction(async (c) => {
        const result = await compactDocument(c, row.document_id);
        if (result)
          await journal(c, {
            organizationId: result.organizationId,
            actor: SYSTEM_ACTOR,
            action: "page.content_compacted",
            objectType: "page",
            objectId: row.document_id,
          });
        return result;
      });
      if (result) {
        compacted++;
        pruned += result.pruned;
      }
    } catch {
      failed++;
      console.error("document_compaction_failed");
    }
  }
  const result = { compacted, pruned, failed };
  await pool.query(
    `INSERT INTO job_runs(job,last_success_at,last_failure_at,consecutive_failures,last_result)
     VALUES('document_compaction',CASE WHEN $1=0 THEN now() END,CASE WHEN $1>0 THEN now() END,$1,$2) ON CONFLICT(job) DO UPDATE
     SET last_success_at=CASE WHEN $1=0 THEN now() ELSE job_runs.last_success_at END,
         last_failure_at=CASE WHEN $1>0 THEN now() ELSE job_runs.last_failure_at END,
         consecutive_failures=CASE WHEN $1=0 THEN 0 ELSE job_runs.consecutive_failures+1 END,last_result=EXCLUDED.last_result`,
    [failed ? 1 : 0, JSON.stringify(result)],
  );
  if (failed) throw new Error("document_compaction_batch_failed");
  return result;
}
