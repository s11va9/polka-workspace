import { randomUUID, createHash } from "node:crypto";
import { transaction, type PoolClient } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  ChatPageSchema,
  ChatMessageSchema,
  ChatResultSchema,
  type ChatQuery,
  type ChatCommand,
} from "@polka/contracts";
import { taskAccess } from "../../tasks/index.js";
import { memberAccess, people, journal } from "../../identity/index.js";
import { idempotent, assertVersion, emit } from "../../../commands.js";
type Message = {
  id: string;
  task_id: string;
  author_id: string;
  client_message_id: string;
  fingerprint: string;
  sequence: number;
  text: string;
  mentions: string[];
  reply_to: string | null;
  root_id: string | null;
  version: number;
  deleted_at: Date | null;
  edited_at: Date | null;
  created_at: Date;
  reply_count: number;
};
type Conversation = { task_id: string; version: number; last_sequence: number };
const select =
  "SELECT m.*,(SELECT count(*)::int FROM chat_messages r WHERE r.root_id=m.id AND r.deleted_at IS NULL) AS reply_count FROM chat_messages m";
const missing = () => new DomainError("not_found", 404, "Сообщение не найдено");
async function find(c: PoolClient, task: string, id: string) {
  return (await c.query<Message>(select + " WHERE m.task_id=$1 AND m.id=$2", [task, id])).rows[0];
}
async function messages(c: PoolClient, actor: Actor, project: string, rows: Message[]) {
  const ids = [...new Set(rows.flatMap((r) => [r.author_id, ...(r.deleted_at ? [] : r.mentions)]))];
  const names = await people(actor.organizationId, ids, c),
    access = await memberAccess(project, ids, c);
  const person = (id: string) => ({
    id,
    name: names.get(id) ?? "Удалённая учётная запись",
    active: access.get(id)?.capabilities.includes("read") ?? false,
  });
  const reactions = await c.query<{ message_id: string; emoji: string; count: number; mine: boolean }>(
    "SELECT message_id,emoji,count(*)::int AS count,bool_or(user_id=$2) AS mine FROM chat_reactions WHERE message_id=ANY($1::uuid[]) GROUP BY message_id,emoji ORDER BY emoji",
    [rows.map((r) => r.id), actor.id],
  );
  return rows.map((r) =>
    ChatMessageSchema.parse({
      id: r.id,
      taskId: r.task_id,
      clientMessageId: r.client_message_id,
      sequence: r.sequence,
      version: r.version,
      author: person(r.author_id),
      text: r.deleted_at ? "" : r.text,
      deleted: !!r.deleted_at,
      edited: !!r.edited_at,
      createdAt: r.created_at.toISOString(),
      replyTo: r.reply_to,
      rootId: r.root_id,
      mentions: r.deleted_at ? [] : r.mentions.map(person),
      replyCount: r.reply_count,
      reactions: r.deleted_at
        ? []
        : reactions.rows
            .filter((x) => x.message_id === r.id)
            .map((x) => ({ emoji: x.emoji, count: x.count, mine: x.mine })),
    }),
  );
}
export async function readChat(actor: Actor, task: string, input: ChatQuery) {
  return transaction(async (c) => {
    const source = await taskAccess(c, actor, task, "read");
    // A read never creates a conversation or mutates a task.
    const conv = (
      await c.query<Conversation>("SELECT * FROM task_conversations WHERE task_id=$1 FOR SHARE", [task])
    ).rows[0];
    let root: Message | undefined;
    if (input.threadId) {
      root = await find(c, task, input.threadId);
      if (!root || root.root_id) throw missing();
    }
    const values: unknown[] = [task],
      where = ["m.task_id=$1"];
    if (root) {
      values.push(root.id);
      where.push("m.root_id=$" + values.length);
    } else where.push("m.root_id IS NULL");
    if (input.before !== undefined) {
      values.push(input.before);
      where.push("m.sequence<$" + values.length);
    }
    const rows = (
      await c.query<Message>(
        select + " WHERE " + where.join(" AND ") + " ORDER BY m.sequence DESC LIMIT 51",
        values,
      )
    ).rows;
    const more = rows.length > 50,
      page = rows.slice(0, 50).reverse();
    const marker =
      (
        await c.query<{ sequence: number }>(
          "SELECT sequence FROM chat_read_markers WHERE task_id=$1 AND user_id=$2",
          [task, actor.id],
        )
      ).rows[0]?.sequence ?? 0;
    const unread = (
      await c.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM chat_messages WHERE task_id=$1 AND sequence>$2 AND author_id<>$3 AND deleted_at IS NULL",
        [task, marker, actor.id],
      )
    ).rows[0]!.n;
    const mapped = await messages(c, actor, source.projectId, [...page, ...(root ? [root] : [])]);
    return ChatPageSchema.parse({
      messages: mapped.slice(0, page.length),
      root: root ? mapped.at(-1) : null,
      lastSequence: conv?.last_sequence ?? 0,
      version: conv?.version ?? 1,
      readSequence: marker,
      unreadCount: unread,
      nextBefore: more ? page[0]!.sequence : null,
    });
  });
}
export async function chatCommand(actor: Actor, task: string, input: ChatCommand) {
  return transaction(async (c) => {
    const p = input.payload,
      source = await taskAccess(c, actor, task, p.action === "read" ? "read" : "comment");
    await c.query(
      "INSERT INTO task_conversations(task_id,organization_id,project_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [task, actor.organizationId, source.projectId],
    );
    const conv = (
      await c.query<Conversation>("SELECT * FROM task_conversations WHERE task_id=$1 FOR UPDATE", [task])
    ).rows[0]!;
    const current = "messageId" in p ? await find(c, task, p.messageId) : undefined;
    if ("messageId" in p && !current) throw missing();
    if ((p.action === "edit" || p.action === "delete") && current!.author_id !== actor.id)
      throw new DomainError("forbidden", 403, "Изменять или удалять можно только свои сообщения");
    return idempotent(
      c,
      actor,
      "chat.command",
      input.commandId,
      { task, ...input },
      ChatResultSchema,
      async () => {
        if (p.action === "read") {
          if (p.sequence > conv.last_sequence)
            throw new DomainError("invalid_read", 400, "Сообщение ещё не существует");
          await c.query(
            "INSERT INTO chat_read_markers(task_id,user_id,sequence) VALUES($1,$2,$3) ON CONFLICT(task_id,user_id) DO UPDATE SET sequence=greatest(chat_read_markers.sequence,EXCLUDED.sequence),updated_at=now()",
            [task, actor.id, p.sequence],
          );
          const marker = (
            await c.query<{ sequence: number }>(
              "SELECT sequence FROM chat_read_markers WHERE task_id=$1 AND user_id=$2",
              [task, actor.id],
            )
          ).rows[0]!;
          return { id: task, version: conv.version, sequence: marker.sequence };
        }
        if (p.action === "send") {
          const fingerprint = createHash("sha256").update(JSON.stringify(p)).digest("hex");
          const previous = (
            await c.query<Message>(
              "SELECT * FROM chat_messages WHERE task_id=$1 AND author_id=$2 AND client_message_id=$3",
              [task, actor.id, p.clientMessageId],
            )
          ).rows[0];
          if (previous) {
            if (previous.fingerprint !== fingerprint)
              throw new DomainError(
                "idempotency_conflict",
                409,
                "clientMessageId уже использован с другим сообщением",
              );
            return { id: previous.id, version: previous.version, sequence: previous.sequence };
          }
        }
        if (current) {
          assertVersion(current.version, input.expectedVersion!);
          if (current.deleted_at) throw new DomainError("conflict", 409, "Сообщение удалено");
        }
        if ("mentions" in p) {
          const added = p.mentions.filter((id) => !current?.mentions.includes(id)),
            members = await memberAccess(source.projectId, added, c, true);
          if (added.some((id) => !members.get(id)?.capabilities.includes("read")))
            throw new DomainError(
              "invalid_mention",
              400,
              "Упомянуть можно только доступного участника проекта",
            );
        }
        const id = p.action === "send" ? randomUUID() : current!.id;
        if (p.action === "send") {
          const parent = p.replyTo ? await find(c, task, p.replyTo) : undefined;
          if (p.replyTo && !parent) throw missing();
          const sequence = conv.last_sequence + 1;
          await c.query(
            "INSERT INTO chat_messages(id,task_id,author_id,client_message_id,fingerprint,sequence,text,mentions,reply_to,root_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
            [
              id,
              task,
              actor.id,
              p.clientMessageId,
              createHash("sha256").update(JSON.stringify(p)).digest("hex"),
              sequence,
              p.text,
              p.mentions,
              p.replyTo,
              parent ? (parent.root_id ?? parent.id) : null,
            ],
          );
          await c.query("UPDATE task_conversations SET last_sequence=$2 WHERE task_id=$1", [task, sequence]);
        } else if (p.action === "edit")
          await c.query(
            "UPDATE chat_messages SET text=$2,mentions=$3,edited_at=now(),version=version+1 WHERE id=$1",
            [id, p.text, p.mentions],
          );
        else if (p.action === "delete") {
          await c.query(
            "UPDATE chat_messages SET text='',mentions='{}',deleted_at=now(),version=version+1 WHERE id=$1",
            [id],
          );
          await c.query("DELETE FROM chat_reactions WHERE message_id=$1", [id]);
        } else {
          if (p.active)
            await c.query(
              "INSERT INTO chat_reactions(message_id,user_id,emoji) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
              [id, actor.id, p.emoji],
            );
          else
            await c.query("DELETE FROM chat_reactions WHERE message_id=$1 AND user_id=$2 AND emoji=$3", [
              id,
              actor.id,
              p.emoji,
            ]);
          await c.query("UPDATE chat_messages SET version=version+1 WHERE id=$1", [id]);
        }
        const after = (await find(c, task, id))!;
        const updated = (
          await c.query<Conversation>(
            "UPDATE task_conversations SET version=version+1 WHERE task_id=$1 RETURNING *",
            [task],
          )
        ).rows[0]!;
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "message." + p.action,
          objectType: "task",
          objectId: task,
          correlationId: input.commandId,
        });
        await emit(
          c,
          actor,
          {
            eventType: (
              {
                send: "message.created",
                edit: "message.edited",
                delete: "message.deleted",
                react: "message.reacted",
              } as const
            )[p.action],
            aggregateId: task,
            aggregateVersion: updated.version,
            scopeId: source.projectId,
            payload: {
              taskId: task,
              messageId: id,
              sequence: after.sequence,
              ...(p.action === "send" || p.action === "edit"
                ? { addedMentions: p.mentions.filter((id) => !current?.mentions.includes(id)) }
                : {}),
            },
          },
          input.commandId,
        );
        return { id, version: after.version, sequence: after.sequence };
      },
    );
  });
}
