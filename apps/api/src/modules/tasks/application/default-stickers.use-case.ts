import type { PoolClient } from "@polka/db";
import { starterBoard, type Language } from "@polka/contracts";
const starterLabels = {
  en: { complexity: "Complexity", levels: ["Easy", "Medium", "Hard"], sprint: "Sprint" },
  "zh-CN": { complexity: "复杂度", levels: ["简单", "中等", "复杂"], sprint: "迭代" },
};

// Only called inside the project.create transaction immediately after INSERT.
// The board trigger and sticker function supply stable IDs and option colors.
// Names are shared content once created. Changing a profile never rewrites them.
export async function initializeProjectDefaults(
  c: PoolClient,
  organizationId: string,
  projectId: string,
  createdBy: string,
  language: Language = "ru",
) {
  await c.query("SELECT initialize_task_stickers($1,$2,$3)", [organizationId, projectId, createdBy]);
  if (language === "ru") return;
  const labels = starterLabels[language];
  const board = starterBoard[language];
  await c.query(
    `WITH initial_board AS (
       UPDATE project_boards SET name=$2 WHERE project_id=$1 AND position=0 RETURNING id
     ), initial_columns AS (
       UPDATE board_columns SET name=($3::text[])[position+1]
       WHERE board_id IN (SELECT id FROM initial_board) AND position BETWEEN 0 AND 3
     )
     UPDATE task_field_definitions AS f
     SET name=CASE WHEN type='sprint' THEN $4 ELSE $5 END,
         options=CASE WHEN type='sprint' THEN options ELSE
           (SELECT jsonb_agg(item || jsonb_build_object('label', ($6::text[])[i::int]) ORDER BY i)
              FROM jsonb_array_elements(f.options) WITH ORDINALITY AS opt(item,i))
         END
     WHERE project_id=$1 AND ((type='select' AND name='Сложность') OR (type='sprint' AND name='Спринт'))`,
    [projectId, board.name, board.columns, labels.sprint, labels.complexity, labels.levels],
  );
}
