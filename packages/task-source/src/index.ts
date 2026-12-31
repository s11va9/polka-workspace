import type { PoolClient } from "@polka/db";
// Public source projection for notification readers/workers. Owns task/message visibility SQL;
// consumers use this projection rather than importing an API module's private repository.
export const notificationSourcesSQL = `SELECT t.id,t.project_id,t.organization_id,t.title,
 s.prefix||'-'||t.number AS key,t.due_date::text AS due_date,t.status
 FROM tasks t JOIN task_sequences s ON s.organization_id=t.organization_id
 JOIN projects p ON p.id=t.project_id AND p.organization_id=t.organization_id
 JOIN project_boards b ON b.id=t.board_id AND b.project_id=t.project_id
 WHERE t.archived_at IS NULL AND t.deleted_at IS NULL AND p.archived_at IS NULL AND b.archived_at IS NULL`;
export type NotificationSource = {
  id: string;
  project_id: string;
  organization_id: string;
  title: string;
  key: string;
  due_date: string | null;
  status: string;
};
export async function notificationSource(
  c: PoolClient,
  taskId: string,
  projectId: string,
  messageId: string | null = null,
) {
  const source = (
    await c.query<NotificationSource>(
      `WITH sources AS (${notificationSourcesSQL}) SELECT * FROM sources WHERE id=$1 AND project_id=$2`,
      [taskId, projectId],
    )
  ).rows[0];
  if (!source) return null;
  if (
    messageId &&
    !(
      await c.query("SELECT 1 FROM chat_messages WHERE id=$1 AND task_id=$2 AND deleted_at IS NULL", [
        messageId,
        taskId,
      ])
    ).rowCount
  )
    return null;
  return source;
}
export async function notificationWatchers(c: PoolClient, taskId: string) {
  return (
    await c.query<{ user_id: string }>(
      "SELECT user_id FROM task_assignees WHERE task_id=$1 UNION SELECT user_id FROM task_followers WHERE task_id=$1",
      [taskId],
    )
  ).rows.map((r) => r.user_id);
}
export async function currentMentionIds(c: PoolClient, taskId: string, messageId: string) {
  return (
    (
      await c.query<{ mentions: string[] }>(
        "SELECT mentions FROM chat_messages WHERE id=$1 AND task_id=$2 AND deleted_at IS NULL",
        [messageId, taskId],
      )
    ).rows[0]?.mentions ?? []
  );
}

export const notificationMessagesSQL = "SELECT id,task_id FROM chat_messages WHERE deleted_at IS NULL";
