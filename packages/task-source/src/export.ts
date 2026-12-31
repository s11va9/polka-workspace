import type { PoolClient } from "@polka/db";
// Tasks own this export projection. Canonical IDs, all boards/subtasks; no linked private labels,
// attachments, messages or identity contact data. One SQL snapshot includes nested field/checklist data.
export async function exportTasks(c: PoolClient, projectId: string, after: string | null) {
  return (
    await c.query<{ id: string; data: Record<string, unknown> }>(
      `SELECT t.id,jsonb_build_object(
 'id',t.id,'key',s.prefix||'-'||t.number,'version',t.version,'title',t.title,'status',t.status,
 'priority',t.priority,'type',t.type,'parentId',t.parent_id,'boardId',t.board_id,'columnId',t.column_id,
 'startDate',t.start_date,'dueDate',t.due_date,'milestone',t.milestone,'description',t.description,
 'assignees',COALESCE((SELECT jsonb_agg(a.user_id ORDER BY a.user_id) FROM task_assignees a WHERE a.task_id=t.id),'[]'),
 'checklist',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',i.id,'text',i.text,'done',i.done,'position',i.position,'assigneeId',i.assignee_id,'dueDate',i.due_date) ORDER BY i.position,i.id) FROM task_checklist_items i WHERE i.task_id=t.id),'[]'),
 'fields',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'type',f.type,'options',f.options,'value',v.value) ORDER BY f.position,f.id) FROM task_field_definitions f LEFT JOIN task_field_values v ON v.task_id=t.id AND v.field_id=f.id WHERE f.project_id=t.project_id AND f.archived_at IS NULL),'[]')
 ) AS data FROM tasks t JOIN task_sequences s ON s.organization_id=t.organization_id
 JOIN project_boards b ON b.id=t.board_id AND b.project_id=t.project_id
 WHERE t.project_id=$1 AND t.archived_at IS NULL AND t.deleted_at IS NULL AND b.archived_at IS NULL
 AND ($2::uuid IS NULL OR t.id>$2) ORDER BY t.id LIMIT 200`,
      [projectId, after],
    )
  ).rows;
}
