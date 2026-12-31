import { currentLanguage, tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import { MessageSquare } from "lucide-react";
import { PersonLink } from "../../identity/person-link.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DocumentCommentCommandSchema, type DocumentCommentCommand, type PageCard } from "@polka/contracts";
import type { DocumentSelection, RevealCommentAnchor } from "@polka/editor";
import { ApiError } from "@polka/api-client";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import "./comments.css";
const read = (key: string) => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    /* Exact intent and draft also remain in mounted state. */
  }
};
function Composer({
  storageKey,
  initial = "",
  disabled,
  label,
  onSend,
}: {
  storageKey: string;
  initial?: string;
  disabled: boolean;
  label: string;
  onSend: (body: string) => void;
}) {
  const [body, setBody] = useState(() => read(storageKey)?.slice(0, 10000) ?? initial);
  return (
    <form
      className="document-comment-composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim() && !disabled) onSend(body);
      }}
    >
      <label>
        {label}
        <textarea
          aria-label={label}
          value={body}
          maxLength={10000}
          rows={4}
          disabled={disabled}
          onChange={(e) => {
            setBody(e.target.value);
            store(storageKey, e.target.value);
          }}
        />
      </label>
      <Button type="submit" size="sm" disabled={disabled || !body.trim()}>
        {tr("Отправить")}
      </Button>
    </form>
  );
}
export function PageCommentPanel({
  page,
  me,
  saved,
  selection,
  onReveal,
  container,
}: {
  page: PageCard;
  me: string;
  saved: boolean;
  selection: DocumentSelection | null;
  onReveal: (anchor: RevealCommentAnchor) => void;
  container: React.RefObject<HTMLDivElement | null>;
}) {
  const key = `polka:page-comments:${me}:${page.id}`;
  const [open, setOpen] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [cursor, setCursor] = useState<string | null>(null),
    [messageCursor, setMessageCursor] = useState<string | null>(null),
    [edit, setEdit] = useState<{ id: string; body: string } | null>(null),
    [confirm, setConfirm] = useState<{ messageId: string | null } | null>(null),
    [error, setError] = useState(""),
    [generation, setGeneration] = useState(0);
  const [held, setHeld] = useState<DocumentCommentCommand | null>(() => {
    try {
      const s = read(key);
      return s ? DocumentCommentCommandSchema.parse(JSON.parse(s)) : null;
    } catch {
      return null;
    }
  });
  const opener = useRef<HTMLButtonElement | null>(null),
    cache = useQueryClient();
  const q = useQuery({
    queryKey: ["page-comments", me, page.id, cursor],
    queryFn: () => client.pageComments(page.id, cursor ?? undefined),
    enabled: open,
    refetchInterval: open ? 5000 : false,
  });
  const detail = useQuery({
    queryKey: ["page-comment", me, page.id, selected, messageCursor],
    queryFn: () => client.pageComment(page.id, selected!, messageCursor ?? undefined),
    enabled: open && !!selected,
    refetchInterval: open ? 5000 : false,
  });
  const clear = () => {
    setHeld(null);
    store(key, null);
  };
  const pick = (id: string | null) => {
    setSelected(id);
    setMessageCursor(null);
    setEdit(null);
    setConfirm(null);
    setError("");
  };
  const draftKey = (target: string) => `${key}:draft:${target}`;
  const mutation = useMutation({
    mutationFn: async (payload: DocumentCommentCommand["payload"] | null) => {
      let intent = held;
      if (!intent) {
        if (!payload) throw new Error(tr("Нет ожидающего действия"));
        intent = DocumentCommentCommandSchema.parse({ commandId: crypto.randomUUID(), payload });
        setHeld(intent);
        store(key, JSON.stringify(intent));
      }
      return { result: await client.editPageComment(page.id, intent), intent };
    },
    onSuccess: async ({ result, intent }) => {
      const p = intent.payload;
      if (p.action === "create" || p.action === "reply" || p.action === "edit")
        store(
          draftKey(
            p.action === "create"
              ? "new"
              : p.action === "edit"
                ? `${p.threadId}:edit:${p.messageId}`
                : `${p.threadId}:reply`,
          ),
          null,
        );
      clear();
      setError("");
      setGeneration((n) => n + 1);
      setCursor(null);
      pick(p.action === "delete_thread" ? null : result.id);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["page-comments", me, page.id] }),
        cache.invalidateQueries({ queryKey: ["page-comment", me, page.id] }),
      ]);
    },
    onError: (reason) => {
      setError(explain(reason, tr("Не удалось подтвердить действие. Повторите тот же запрос.")));
      if (reason instanceof ApiError && reason.status >= 400 && reason.status < 500) {
        clear();
        void cache.invalidateQueries({ queryKey: ["page-comment", me, page.id] });
        void q.refetch();
      }
    },
  });
  const run = (payload: DocumentCommentCommand["payload"] | null) => {
    setError("");
    mutation.mutate(payload);
  };
  const pending = mutation.isPending || !!held;
  const thread = detail.isError ? undefined : detail.data?.thread;
  return (
    <>
      <Button variant="ghost" size="sm" ref={opener} onClick={() => setOpen(true)}>
        <MessageSquare size={15} /> {tr("Комментарии")}
      </Button>
      {selection && saved && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            pick(null);
            setOpen(true);
          }}
        >
          {tr("Комментировать выделение")}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={container}
          finalFocus={opener}
          className="document-comments-dialog"
          data-empty={q.isSuccess && !q.data.threads.length && !selected && !cursor}
        >
          <DialogHeader>
            <DialogTitle>{tr("Комментарии страницы")}</DialogTitle>
            <DialogDescription>
              {q.isSuccess && !q.data.threads.length && !selected && !cursor
                ? tr("Обсуждений пока нет.")
                : page.title}
            </DialogDescription>
          </DialogHeader>
          {error && <p role="alert">{error}</p>}
          {held && (
            <div className="document-comment-retry" role="status">
              <p>{tr("Запрос ещё не подтверждён. Текст и действие сохранены.")}</p>
              <Button size="sm" disabled={mutation.isPending} onClick={() => run(null)}>
                {tr("Повторить запрос")}
              </Button>
            </div>
          )}
          {q.isLoading && <p role="status">{tr("Загружаем обсуждения…")}</p>}
          {q.isError ? (
            <div role="alert">
              <p>{explain(q.error, tr("Обсуждения недоступны"))}</p>
              <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
                {tr("Обновить")}
              </Button>
            </div>
          ) : (
            q.data && (
              <div className="document-comments-grid">
                {(q.data.threads.length > 0 || cursor) && (
                  <nav aria-label={tr("Обсуждения страницы")} className="document-comment-list">
                    <Button
                      variant={selected === null ? "secondary" : "ghost"}
                      disabled={pending}
                      onClick={() => pick(null)}
                    >
                      {tr("Новое обсуждение")}
                    </Button>
                    {!q.data.threads.length && <p>{tr("Обсуждений пока нет.")}</p>}
                    {q.data.threads.map((t) => (
                      <Button
                        key={t.id}
                        variant={selected === t.id ? "secondary" : "ghost"}
                        disabled={pending}
                        onClick={() => pick(t.id)}
                      >
                        <span>
                          <strong>{t.firstMessage.authorName}</strong>
                          <span>{t.firstMessage.body?.slice(0, 140) ?? tr("Сообщение удалено")}</span>
                          <small>
                            {t.resolvedAt
                              ? tr("Решено")
                              : t.anchor.state === "orphaned"
                                ? tr("Фрагмент удалён")
                                : tr("Открыто")}
                          </small>
                        </span>
                      </Button>
                    ))}
                    {q.data.nextCursor && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        onClick={() => setCursor(q.data!.nextCursor)}
                      >
                        {tr("Следующие обсуждения")}
                      </Button>
                    )}
                    {cursor && (
                      <Button variant="ghost" size="sm" disabled={pending} onClick={() => setCursor(null)}>
                        {tr("К новым обсуждениям")}
                      </Button>
                    )}
                  </nav>
                )}
                <section className="document-comment-detail" aria-label={tr("Обсуждение")}>
                  {!selected ? (
                    <>
                      {!q.data.canComment ? (
                        <p>{tr("У вас доступ только для чтения.")}</p>
                      ) : selection && saved ? (
                        <>
                          <blockquote>{selection.text}</blockquote>
                          <Composer
                            key={`new:${generation}`}
                            storageKey={draftKey("new")}
                            disabled={pending || !saved || !selection || !q.data.canComment}
                            label={tr("Новый комментарий")}
                            onSend={(body) => {
                              if (selection)
                                run({
                                  action: "create",
                                  body,
                                  expectedContentSeq: selection.contentSeq,
                                  start: selection.start,
                                  end: selection.end,
                                });
                            }}
                          />
                        </>
                      ) : (
                        <div className="document-comment-empty">
                          <p>
                            {tr(
                              "Чтобы начать обсуждение, выделите до 5000 знаков в одном абзаце или заголовке.",
                            )}
                          </p>
                          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                            {tr("К документу")}
                          </Button>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {detail.isLoading && <p role="status">{tr("Загружаем сообщения…")}</p>}
                      {detail.isError && (
                        <div role="alert">
                          <p>{explain(detail.error, tr("Обсуждение недоступно"))}</p>
                          <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>
                            {tr("Обновить обсуждение")}
                          </Button>
                        </div>
                      )}
                      {thread && detail.data && (
                        <>
                          <div className="document-comment-actions">
                            <strong>
                              {thread.resolvedAt ? tr("Обсуждение решено") : tr("Открытое обсуждение")}
                            </strong>
                            {thread.anchor.state === "orphaned" ? (
                              <p role="status">
                                {tr("Фрагмент удалён или перестроен. Обсуждение сохранено без привязки.")}
                              </p>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  const a = thread.anchor;
                                  if (a.state === "anchored") {
                                    setOpen(false);
                                    onReveal({ ...a, requestId: crypto.randomUUID() });
                                  }
                                }}
                              >
                                {tr("Показать фрагмент")}
                              </Button>
                            )}
                            {thread.canResolve && (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={pending}
                                onClick={() =>
                                  run({
                                    action: "resolve",
                                    threadId: thread.id,
                                    expectedVersion: thread.version,
                                    resolved: !thread.resolvedAt,
                                  })
                                }
                              >
                                {thread.resolvedAt ? tr("Открыть снова") : tr("Отметить решённым")}
                              </Button>
                            )}
                            {thread.canDelete && (
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={pending}
                                onClick={() => setConfirm({ messageId: null })}
                              >
                                {tr("Удалить обсуждение")}
                              </Button>
                            )}
                          </div>
                          <div aria-label={tr("Сообщения обсуждения")} className="document-comment-messages">
                            {detail.data.messages.map((m) => (
                              <article key={m.id}>
                                <header>
                                  <PersonLink id={m.authorId} name={m.authorName}>
                                    <strong>{m.authorId === me ? tr("Вы") : m.authorName}</strong>
                                  </PersonLink>
                                  <time dateTime={m.createdAt}>
                                    {new Date(m.createdAt).toLocaleString(currentLanguage(), {
                                      day: "numeric",
                                      month: "short",
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </time>
                                </header>
                                <p>{m.body ?? tr("Сообщение удалено")}</p>
                                {m.authorId === me && !m.deletedAt && detail.data!.canComment && (
                                  <div className="document-comment-actions">
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={pending}
                                      onClick={() => setEdit({ id: m.id, body: m.body! })}
                                    >
                                      {tr("Изменить сообщение")}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      disabled={pending}
                                      onClick={() => setConfirm({ messageId: m.id })}
                                    >
                                      {tr("Удалить сообщение")}
                                    </Button>
                                  </div>
                                )}
                              </article>
                            ))}
                          </div>
                          {detail.data.nextCursor && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={pending}
                              onClick={() => setMessageCursor(detail.data!.nextCursor)}
                            >
                              {tr("Следующие сообщения")}
                            </Button>
                          )}
                          {messageCursor && (
                            <Button size="sm" variant="ghost" onClick={() => setMessageCursor(null)}>
                              {tr("Начало обсуждения")}
                            </Button>
                          )}
                          {confirm && (
                            <div className="document-comment-confirm">
                              <p>
                                {tr("Удалить")}{" "}
                                {confirm.messageId ? tr("сообщение") : tr("обсуждение вместе с сообщениями")}?
                              </p>
                              <Button
                                size="sm"
                                disabled={pending}
                                onClick={() =>
                                  run(
                                    confirm.messageId
                                      ? {
                                          action: "delete_message",
                                          threadId: thread.id,
                                          messageId: confirm.messageId,
                                          expectedVersion: thread.version,
                                        }
                                      : {
                                          action: "delete_thread",
                                          threadId: thread.id,
                                          expectedVersion: thread.version,
                                        },
                                  )
                                }
                              >
                                {tr("Подтвердить удаление")}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={pending}
                                onClick={() => setConfirm(null)}
                              >
                                {tr("Отмена")}
                              </Button>
                            </div>
                          )}
                          {edit ? (
                            <>
                              <Composer
                                key={`${thread.id}:edit:${edit.id}:${generation}`}
                                storageKey={draftKey(`${thread.id}:edit:${edit.id}`)}
                                initial={edit.body}
                                label={tr("Изменить комментарий")}
                                disabled={pending || !detail.data.canComment}
                                onSend={(body) =>
                                  run({
                                    action: "edit",
                                    threadId: thread.id,
                                    messageId: edit.id,
                                    expectedVersion: thread.version,
                                    body,
                                  })
                                }
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={pending}
                                onClick={() => setEdit(null)}
                              >
                                {tr("Отменить изменение")}
                              </Button>
                            </>
                          ) : (
                            !thread.resolvedAt && (
                              <Composer
                                key={`${thread.id}:reply:${generation}`}
                                storageKey={draftKey(`${thread.id}:reply`)}
                                label={tr("Ответ в обсуждение")}
                                disabled={pending || !detail.data.canComment}
                                onSend={(body) =>
                                  run({
                                    action: "reply",
                                    threadId: thread.id,
                                    expectedVersion: thread.version,
                                    body,
                                  })
                                }
                              />
                            )
                          )}
                          {!detail.data.canComment && <p>{tr("У вас доступ только для чтения.")}</p>}
                        </>
                      )}
                    </>
                  )}
                </section>
              </div>
            )
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
