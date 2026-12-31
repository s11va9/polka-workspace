import type { PoolClient } from "@polka/db";
export type TemplateRow = {
  id: string;
  organization_id: string;
  page_id: string;
  name: string;
  schema_version: string;
  content_seq: string;
  content: unknown;
  assets: unknown;
  asset_count: number;
  created_by: string;
  created_at: Date;
};
export async function findTemplate(c: PoolClient, id: string, org: string) {
  return (
    await c.query<TemplateRow>(
      "SELECT *,jsonb_array_length(assets) AS asset_count,content_seq::text AS content_seq FROM document_templates WHERE id=$1 AND organization_id=$2",
      [id, org],
    )
  ).rows[0];
}

export type TemplateMetadata = Omit<TemplateRow, "content" | "assets">;
export const templateMetadataProjection =
  "t.id,t.organization_id,t.page_id,t.name,t.schema_version,t.content_seq::text AS content_seq,jsonb_array_length(t.assets) AS asset_count,t.created_by,t.created_at";
