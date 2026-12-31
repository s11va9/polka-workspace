import type { PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";
import type { SearchQuery, SearchItem } from "@polka/contracts";
import { normalizeTaskKey, taskSearchSourceSQL, taskSearchKeyPrefix } from "../../tasks/index.js";
import { pageSearchSourceSQL } from "../../documents/index.js";
import { projectSearchSourceSQL } from "../../workspace/index.js";
export async function querySearch(c: PoolClient, actor: Actor, input: SearchQuery, scopes: string[]) {
  const prefix = (await taskSearchKeyPrefix(c, actor.organizationId))?.toLocaleUpperCase("en");
  const normalized = normalizeTaskKey(input.q).toLocaleUpperCase("en");
  const q = prefix && /^\d+$/.test(normalized) ? prefix + "-" + normalized : normalized;
  // Keep the non-indexable derived key predicate out of ordinary FTS plans.
  const couldBeKey = Boolean(
    prefix && (q === prefix || (q.startsWith(prefix + "-") && /^\d*$/.test(q.slice(prefix.length + 1)))),
  );
  const escaped = input.q.replace(/[\\%_]/g, "\\$&");
  const rows = await c.query<{ items: SearchItem[]; total: number }>(
    `
 WITH sources AS (
  ${taskSearchSourceSQL} UNION ALL ${pageSearchSourceSQL} UNION ALL ${projectSearchSourceSQL}
 ), query AS (
  SELECT websearch_to_tsquery('russian',$4) || websearch_to_tsquery('simple',$4) AS terms
 ), matches AS MATERIALIZED (
  SELECT kind,id,title,body,key,project_id,project_name,
   (CASE WHEN lower(key)=lower($12) THEN 10 ELSE 0 END + ts_rank(vector,query.terms) + ts_rank(body_vector,query.terms) + similarity(title,$4)) AS rank
  FROM sources CROSS JOIN query
  WHERE organization_id=$1 AND (project_id=ANY($2::uuid[]) OR
   (project_id IS NULL AND owner_id=$3 AND $7::boolean))
   AND ($5::text IS NULL OR kind=$5)
   AND (vector @@ query.terms OR body_vector @@ query.terms OR title ILIKE $6 ESCAPE E'\\\\' OR title % $4 OR title %> $4 OR ($11::boolean AND (key ILIKE ($10 || '%') ESCAPE E'\\\\' OR lower(key)=lower($4))))
 ), matched AS (
  SELECT DISTINCT ON (kind,id) * FROM matches ORDER BY kind,id,rank DESC,body
 ), selected AS (
  SELECT kind,id,title,
   substring(regexp_replace(body,E'[\\n\\r\\t]+',' ','g') from greatest(1,position(lower($4) in lower(body))-60) for 240) AS snippet,
   key,project_id AS "projectId",project_name AS "projectName"
  FROM matched ORDER BY rank DESC,title,kind,id LIMIT $8 OFFSET $9
 )
 SELECT coalesce((SELECT jsonb_agg(s) FROM selected s),'[]'::jsonb) AS items,
  (SELECT count(*)::integer FROM matched) AS total`,
    [
      actor.organizationId,
      scopes,
      actor.id,
      input.q,
      input.kind ?? null,
      "%" + escaped + "%",
      actor.accountType === "internal" && !input.projectId,
      input.limit,
      input.offset,
      q.replace(/[\\%_]/g, "\\$&"),
      couldBeKey,
      q,
    ],
  );
  const row = rows.rows[0]!;
  // PostgreSQL lengths count Unicode characters; contracts count UTF-16 code units.
  for (const item of row.items) {
    item.snippet = item.snippet.slice(0, 240);
    if (/[\uD800-\uDBFF]$/.test(item.snippet)) item.snippet = item.snippet.slice(0, -1);
  }
  return {
    ...row,
    nextOffset:
      input.offset + row.items.length < row.total && input.offset + input.limit <= 1000
        ? input.offset + input.limit
        : null,
  };
}
