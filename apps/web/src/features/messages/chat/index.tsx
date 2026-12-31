import { localDateFormat, tr } from "@polka/ui/locale";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, ArrowLeft, Reply, Send, AtSign } from "lucide-react";
import {
  ChatCommandSchema,
  ChatEmoji,
  Id,
  z,
  type ChatCommand,
  type ChatMessage,
  type Project,
} from "@polka/contracts";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { ApiError } from "@polka/api-client";
import { client, explain } from "../../../api.js";
import { initials, PersonLink } from "../../identity/person-link.js";
import "./chat.css";
const composition = z.object({
  text: z.string().max(8000),
  mentions: z.array(Id).max(20),
  replyTo: Id.nullable().catch(null),
});
type Draft = z.infer<typeof composition> & {
  editing: { id: string; version: number } | null;
  resume?: z.infer<typeof composition>;
  pending?: ChatCommand | undefined;
};
const empty = (): Draft => ({
  text: "",
  mentions: [],
  replyTo: null,
  editing: null,
});
function restore(key: string): Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const saved = composition.safeParse(d);
    if (!saved.success) return empty();
    const resume = composition.safeParse(d.resume);
    const pending = ChatCommandSchema.safeParse(d.pending);
    return {
      ...saved.data,
      editing:
        d.editing &&
        Id.safeParse(d.editing.id).success &&
        Number.isSafeInteger(d.editing.version) &&
        d.editing.version > 0
          ? d.editing
          : null,
      ...(resume.success ? { resume: resume.data } : {}),
      ...(pending.success ? { pending: pending.data } : {}),
    };
  } catch {
    return empty();
  }
}
export function TaskChat({
  taskId,
  project,
  me,
  writable,
}: {
  taskId: string;
  project: Project;
  me: string;
  writable: boolean;
}) {
  const cache = useQueryClient(),
    [thread, setThread] = useState<string | undefined>(),
    [before, setBefore] = useState<number | undefined>();
  useEffect(() => {
    const reconnect = () => setBefore(undefined);
    window.addEventListener("polka:realtime-ready", reconnect);
    return () => window.removeEventListener("polka:realtime-ready", reconnect);
  }, []);
  const storage = `polka.chat.draft.${me}.${taskId}`;
  const draftKey = (id?: string) => (id ? `${storage}.${id}` : storage);
  const localDrafts = useRef(new Map<string, Draft>());
  const [draft, setDraft] = useState<Draft>(() => restore(storage)),
    [error, setError] = useState("");
  const remember = (d: Draft) => {
    const key = draftKey(thread);
    localDrafts.current.set(key, d);
    setDraft(d);
    try {
      if (d.pending || d.editing || d.replyTo || d.text || d.mentions.length)
        sessionStorage.setItem(key, JSON.stringify(d));
      else sessionStorage.removeItem(key);
    } catch {
      /* In-memory intent remains retryable. */
    }
  };
  const finishEdit = () => remember({ ...empty(), ...draft.resume });
  const q = useQuery({
    queryKey: ["task-chat", me, taskId, thread, before],
    queryFn: () =>
      client.readChat(taskId, {
        ...(thread ? { threadId: thread } : {}),
        ...(before !== undefined ? { before } : {}),
      }),
    refetchInterval: 10000,
  });
  const members = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => client.members(project.id),
  });
  const canComment = writable && project.capabilities.includes("comment");
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["task-chat", me, taskId] });
  };
  const mutation = useMutation({
    mutationFn: (cmd: ChatCommand) =>
      client.chatCommand(taskId, {
        commandId: cmd.commandId,
        payload: cmd.payload,
        ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      }),
    onSuccess: (_result, cmd) => {
      const p = cmd.payload;
      if (p?.action === "edit") finishEdit();
      else if (p?.action === "send") remember(empty());
      else remember({ ...draft, pending: undefined });
      setError("");
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось выполнить действие")));
      if (e instanceof ApiError && e.status < 500) {
        remember({ ...draft, pending: undefined });
        refresh();
      }
    },
  });
  const run = (command: ChatCommand) => {
    remember({ ...draft, pending: command });
    mutation.mutate(command);
  };
  const busy = mutation.isPending || !!draft.pending;
  const recipient = draft.replyTo ?? thread;
  const target =
    q.data?.root?.id === recipient
      ? q.data?.root
      : q.data?.messages.find((message) => message.id === recipient);
  const missingTarget = !!recipient && !draft.editing && (!target || target.deleted);
  const submit = () => {
    if (!canComment || busy || missingTarget || !draft.text.trim()) return;
    run({
      commandId: crypto.randomUUID(),
      ...(draft.editing ? { expectedVersion: draft.editing.version } : {}),
      payload: draft.editing
        ? {
            action: "edit",
            messageId: draft.editing.id,
            text: draft.text,
            mentions: draft.mentions,
          }
        : {
            action: "send",
            clientMessageId: crypto.randomUUID(),
            text: draft.text,
            mentions: draft.mentions,
            replyTo: recipient ?? null,
          },
    });
  };
  useEffect(() => {
    const listener = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }, [taskId, me]);
  const read = useMutation({
    mutationFn: () =>
      client.chatCommand(taskId, {
        commandId: crypto.randomUUID(),
        payload: { action: "read", sequence: q.data!.lastSequence },
      }),
    onSuccess: refresh,
    onError: (e) => setError(explain(e, tr("Не удалось отметить прочитанным"))),
  });
  const openThread = (id?: string) => {
    const key = draftKey(id);
    setDraft(localDrafts.current.get(key) ?? restore(key));
    setError("");
    setThread(id);
    setBefore(undefined);
  };
  const render = (m: ChatMessage) => (
    <article key={m.id} className="chat-message" data-message-id={m.id}>
      <header>
        <PersonLink id={m.author.id} name={m.author.name} active={m.author.active}>
          <span className="chat-avatar" aria-hidden>
            {initials(m.author.name)}
          </span>
          <b>{m.author.name}</b>
        </PersonLink>
        <time dateTime={m.createdAt}>
          {localDateFormat({
            day: "numeric",
            month: "short",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(m.createdAt))}
        </time>
        {m.edited && !m.deleted && <small>{tr("изменено")}</small>}
      </header>
      <p className={m.deleted ? "chat-deleted" : ""}>{m.deleted ? tr("Сообщение удалено") : m.text}</p>
      {!!m.mentions.length && (
        <div className="chat-mentions">
          {m.mentions.map((u) => (
            <span key={u.id}>
              <PersonLink id={u.id} name={u.name} active={u.active}>
                @{u.name}
              </PersonLink>
              {!u.active ? tr(" · не в проекте") : ""}
            </span>
          ))}
        </div>
      )}
      <div className="chat-message-actions">
        {!m.deleted && canComment && (
          <Button
            variant="ghost"
            disabled={busy || !!draft.editing}
            aria-label={tr("Ответить на сообщение {0}", m.author.name)}
            onClick={() => {
              if (!thread) openThread(m.rootId ?? m.id);
              else remember({ ...draft, replyTo: m.id });
            }}
          >
            <Reply size={13} />
            {tr("Ответить")}
          </Button>
        )}
        {!thread && m.replyCount > 0 && (
          <Button variant="ghost" disabled={mutation.isPending} onClick={() => openThread(m.id)}>
            {tr("Ответы (")}
            {m.replyCount})
          </Button>
        )}
        {!m.deleted && m.author.id === me && canComment && (
          <>
            <Button
              variant="ghost"
              disabled={busy || !!draft.editing}
              aria-label={tr("Изменить сообщение {0}", m.sequence)}
              onClick={() =>
                remember({
                  resume: composition.parse(draft),
                  text: m.text,
                  mentions: m.mentions.map((x) => x.id),
                  replyTo: null,
                  editing: { id: m.id, version: m.version },
                })
              }
            >
              {tr("Изменить")}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              aria-label={tr("Удалить сообщение {0}", m.sequence)}
              onClick={() => {
                if (window.confirm(tr("Удалить своё сообщение? Ответы сохранятся.")))
                  run({
                    commandId: crypto.randomUUID(),
                    expectedVersion: m.version,
                    payload: { action: "delete", messageId: m.id },
                  });
              }}
            >
              {tr("Удалить")}
            </Button>
          </>
        )}
      </div>
      {!m.deleted && (
        <div className="chat-reactions">
          {m.reactions.map((r) => (
            <Button
              key={r.emoji}
              variant={r.mine ? "secondary" : "ghost"}
              disabled={!canComment || busy}
              aria-label={tr("Реакция {0}: {1}", r.emoji, r.count)}
              aria-pressed={r.mine}
              onClick={() =>
                run({
                  commandId: crypto.randomUUID(),
                  expectedVersion: m.version,
                  payload: {
                    action: "react",
                    messageId: m.id,
                    emoji: r.emoji,
                    active: !r.mine,
                  },
                })
              }
            >
              {r.emoji} {r.count}
            </Button>
          ))}
          {canComment && (
            <details>
              <summary aria-label={tr("Добавить реакцию к сообщению {0}", m.sequence)}>☺ +</summary>
              <div>
                {ChatEmoji.options
                  .filter((emoji) => !m.reactions.some((r) => r.emoji === emoji))
                  .map((emoji) => (
                    <Button
                      key={emoji}
                      variant="ghost"
                      disabled={busy}
                      aria-label={tr("Добавить реакцию {0}", emoji)}
                      onClick={(e) => {
                        run({
                          commandId: crypto.randomUUID(),
                          expectedVersion: m.version,
                          payload: {
                            action: "react",
                            messageId: m.id,
                            emoji,
                            active: true,
                          },
                        });
                        const menu = e.currentTarget.closest("details");
                        if (menu) {
                          menu.open = false;
                          menu.querySelector("summary")?.focus();
                        }
                      }}
                    >
                      {emoji}
                    </Button>
                  ))}
              </div>
            </details>
          )}
        </div>
      )}
    </article>
  );
  return (
    <section className="task-chat" aria-label={tr("Обсуждение задачи")}>
      <div className="chat-heading">
        {thread ? (
          <Button variant="ghost" disabled={mutation.isPending} onClick={() => openThread()}>
            <ArrowLeft size={14} />
            {tr("Обсуждение")}
          </Button>
        ) : (
          <h3>
            <MessageCircle size={15} />
            {tr("Обсуждение")}
          </h3>
        )}
        {q.data && (
          <span>
            {q.data.unreadCount > 0 ? tr("{0} непрочитанных", q.data.unreadCount) : tr("Всё прочитано")}
          </span>
        )}
        {q.data && q.data.unreadCount > 0 && (
          <Button variant="ghost" disabled={read.isPending} onClick={() => read.mutate()}>
            {tr("Всё прочитано")}
          </Button>
        )}
      </div>
      {q.isPending && <p role="status">{tr("Загружаем сообщения…")}</p>}
      {q.isError ? (
        <div role="alert">
          {tr("Обсуждение недоступно.")} <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
        </div>
      ) : (
        q.data && (
          <>
            {q.data.nextBefore !== null && (
              <Button variant="ghost" onClick={() => setBefore(q.data!.nextBefore!)}>
                {tr("Более ранние сообщения")}
              </Button>
            )}
            {before !== undefined && (
              <Button variant="ghost" onClick={() => setBefore(undefined)}>
                {tr("Последние сообщения")}
              </Button>
            )}
            <div className="chat-message-list">
              {q.data.root && render(q.data.root)}
              {q.data.messages.map(render)}
              {!q.data.messages.length && !q.data.root && (
                <div className="chat-empty">
                  <MessageCircle size={22} />
                  <b>{tr("Начните обсуждение")}</b>
                  <p>{tr("Все договорённости останутся рядом с задачей.")}</p>
                </div>
              )}
            </div>
            {error && (
              <p role="alert" className="chat-error">
                {error}
              </p>
            )}
            {draft.pending && (
              <div className="chat-pending" role="status">
                {tr("Действие ещё не подтверждено.")}{" "}
                <Button disabled={mutation.isPending} onClick={() => mutation.mutate(draft.pending!)}>
                  {tr("Повторить действие")}
                </Button>
              </div>
            )}
            {canComment ? (
              <form
                className="chat-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                {(recipient || draft.editing) && (
                  <div className="chat-reply-context">
                    <Reply size={13} />
                    {draft.editing
                      ? tr("Изменение своего сообщения")
                      : missingTarget
                        ? tr("Выберите сообщение для ответа")
                        : tr("Ответ · {0} · №{1}", target?.author.name, target?.sequence)}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        if (draft.editing) finishEdit();
                        else if (draft.replyTo) remember({ ...draft, replyTo: null });
                        else openThread();
                      }}
                    >
                      {tr("Отмена")}
                    </Button>
                  </div>
                )}
                <textarea
                  aria-label={tr("Сообщение команде")}
                  placeholder={tr("Написать команде…")}
                  maxLength={8000}
                  rows={3}
                  value={draft.text}
                  disabled={busy}
                  onChange={(e) => remember({ ...draft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                <div className="chat-composer-actions">
                  <label>
                    <AtSign size={14} />
                    <select
                      aria-label={tr("Упомянуть участника")}
                      disabled={busy || !members.data || draft.mentions.length >= 20}
                      value=""
                      onChange={(e) => {
                        const u = members.data?.find((x) => x.userId === e.target.value);
                        if (u && !draft.mentions.includes(u.userId))
                          remember({
                            ...draft,
                            mentions: [...draft.mentions, u.userId],
                            text: (draft.text + " @" + u.name + " ").slice(0, 8000),
                          });
                      }}
                    >
                      <option value="">{tr("Упомянуть")}</option>
                      {members.data
                        ?.filter((m) => m.active && !draft.mentions.includes(m.userId))
                        .map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <small>Ctrl / ⌘ + Enter</small>
                  <Button type="submit" disabled={busy || missingTarget || !draft.text.trim()}>
                    <Send size={14} />
                    {draft.editing ? tr("Сохранить") : tr("Отправить")}
                  </Button>
                </div>
                {!!draft.mentions.length && (
                  <div className="chat-mentions">
                    {draft.mentions.map((id) => (
                      <Button
                        key={id}
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          remember({
                            ...draft,
                            mentions: draft.mentions.filter((x) => x !== id),
                          })
                        }
                      >
                        @{members.data?.find((m) => m.userId === id)?.name ?? tr("Участник")} ×
                      </Button>
                    ))}
                  </div>
                )}
              </form>
            ) : (
              <p className="chat-readonly">
                {tr(
                  "Обсуждение доступно для чтения. Для отправки нужно право комментировать активную задачу.",
                )}
              </p>
            )}
          </>
        )
      )}
    </section>
  );
}
