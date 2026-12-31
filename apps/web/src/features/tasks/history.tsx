import { useLanguage, tr } from "@polka/ui/locale";
import { useState, useRef, useEffect, type RefObject } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import type { Project, TaskCard, TaskLifecycleCommand } from "@polka/contracts";
import { Archive, History, Trash2, RotateCcw } from "lucide-react";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import "./history.css";
const actions: Record<string, string> = {
  get "task.created"() {
    return tr("Создана задача");
  },
  get "task.updated"() {
    return tr("Изменена задача");
  },
  get "task.checklist_updated"() {
    return tr("Изменён чек-лист");
  },
  get "task.followers_updated"() {
    return tr("Изменены наблюдатели");
  },
  get "task.link_added"() {
    return tr("Добавлена связь");
  },
  get "task.link_removed"() {
    return tr("Удалена связь");
  },
  get "task.archived"() {
    return tr("В архив с подзадачами");
  },
  get "task.deleted"() {
    return tr("В корзину с подзадачами");
  },
  get "task.restored"() {
    return tr("Восстановлена задача");
  },
};
function useRefresh() {
  const cache = useQueryClient();
  return () => {
    for (const key of [
      "task-card",
      "tasks",
      "task-history",
      "task-recovery",
      "task-links",
      "task-structure",
      "link-targets",
      "projects",
      "boards",
      "board",
      "board-column",
      "task-query",
      "my-work",
      "personal",
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  };
}
export function TaskHistory({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const language = useLanguage();
  const q = useInfiniteQuery({
    queryKey: ["task-history", id, language],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => client.taskHistory(id, pageParam, language),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    enabled: open,
  });
  return (
    <details className="task-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <History size={15} /> {tr("История изменений")}
      </summary>
      {open && (
        <div>
          {q.isPending && <p aria-live="polite">{tr("Загружаем историю…")}</p>}
          {q.isError && (
            <p role="alert">
              {tr("История недоступна.")} <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
            </p>
          )}
          {q.data && !q.isError && (
            <>
              <ol aria-label={tr("Изменения задачи")}>
                {q.data.pages
                  .flatMap((p) => p.entries)
                  .map((e) => (
                    <li key={e.id}>
                      <b>{actions[e.action] ?? tr("Изменение")}</b>
                      <small>
                        {e.actor} · {new Date(e.at).toLocaleString(language)}
                      </small>
                      {e.changes.map((c, i) => (
                        <div className="task-history-change" key={i}>
                          <span>{c.field}</span>
                          <del>{c.before ?? tr("Не задано")}</del>
                          <ins>{c.after ?? tr("Не задано")}</ins>
                        </div>
                      ))}
                    </li>
                  ))}
              </ol>
              {!q.data.pages[0]?.entries.length && <p>{tr("Записей пока нет.")}</p>}
              {q.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={q.isFetchingNextPage}
                  onClick={() => void q.fetchNextPage()}
                >
                  {tr("Ещё изменения")}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </details>
  );
}
export function TaskLifecycleControl({
  card,
  project,
  pending,
  onPending,
  onDismiss,
}: {
  card: TaskCard;
  project: Project;
  pending: TaskLifecycleCommand | undefined;
  onPending: (pending: TaskLifecycleCommand | undefined) => void;
  onDismiss: () => void;
}) {
  const refresh = useRefresh();
  const [confirm, setConfirm] = useState<TaskLifecycleCommand["payload"]["action"] | null>(null);
  const [error, setError] = useState("");
  const canManage =
    project.capabilities.includes("edit_fields") &&
    project.capabilities.includes("manage_structure") &&
    !card.boardArchived;
  const m = useMutation({
    mutationFn: (cmd: TaskLifecycleCommand) => client.taskLifecycle(card.id, cmd),
    onSuccess: () => {
      onPending(undefined);
      setConfirm(null);
      setError("");
      refresh();
      onDismiss();
    },
    onError: (e) => {
      setError(explain(e, tr("Операция не подтверждена. Повторите ту же команду.")));
      if (e instanceof ApiError && e.status < 500) {
        onPending(undefined);
        refresh();
      }
    },
  });
  const run = (action: TaskLifecycleCommand["payload"]["action"]) => {
    const cmd = pending ?? {
      commandId: crypto.randomUUID(),
      expectedVersion: card.version,
      payload: { action },
    };
    onPending(cmd);
    m.mutate(cmd);
  };
  return (
    <section className="task-lifecycle" aria-label={tr("Хранение задачи")}>
      {card.boardArchived && <p>{tr("Доска в архиве. Сначала восстановите её в управлении досками.")}</p>}
      {card.archived && <p>{tr("Задача в архиве. Для изменений восстановите её.")}</p>}
      {canManage && !card.archived && !card.deleted && !card.boardArchived && (
        <>
          <Button
            variant="outline"
            disabled={m.isPending || Boolean(pending)}
            onClick={() => setConfirm("archive")}
          >
            <Archive size={14} /> {tr("В архив с подзадачами")}
          </Button>
          <Button
            variant="ghost"
            disabled={m.isPending || Boolean(pending)}
            onClick={() => setConfirm("trash")}
          >
            <Trash2 size={14} /> {tr("В корзину с подзадачами")}
          </Button>
        </>
      )}
      {canManage && card.archived && !card.deleted && (
        <>
          <Button variant="outline" disabled={m.isPending || Boolean(pending)} onClick={() => run("restore")}>
            <RotateCcw size={14} /> {tr("Восстановить из архива")}
          </Button>
          <Button
            variant="ghost"
            disabled={m.isPending || Boolean(pending)}
            onClick={() => setConfirm("trash")}
          >
            <Trash2 size={14} /> {tr("В корзину с подзадачами")}
          </Button>
        </>
      )}
      {confirm && (
        <div className="task-lifecycle-confirm" role="group" aria-label={tr("Подтверждение перемещения")}>
          <p>
            {confirm === "archive"
              ? tr("Архив уберёт задачу и её подзадачи с доски; прямое чтение останется.")
              : tr("Корзина уберёт задачу и её подзадачи с доски и прямого чтения.")}{" "}
            {tr("Данные сохранятся, операцию можно восстановить.")}
          </p>
          <Button variant="outline" disabled={m.isPending} onClick={() => run(confirm)}>
            {confirm === "archive"
              ? tr("Подтвердить архивирование")
              : tr("Подтвердить перемещение в корзину")}
          </Button>
          <Button variant="ghost" disabled={m.isPending || Boolean(pending)} onClick={() => setConfirm(null)}>
            {tr("Отмена")}
          </Button>
        </div>
      )}
      {pending && !m.isPending && (
        <Button variant="outline" onClick={() => m.mutate(pending)}>
          {tr("Повторить перемещение")}
        </Button>
      )}
      {error && (
        <p role="alert" className="task-card-error">
          {error}
        </p>
      )}
    </section>
  );
}
export function TaskRecovery({
  project,
  onOpen,
  requestOpen = 0,
  returnFocus,
}: {
  project: Project;
  onOpen: (ref: string) => void;
  requestOpen?: number;
  returnFocus?: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false),
    [state, setState] = useState<"archived" | "deleted">("archived"),
    [error, setError] = useState("");
  useEffect(() => {
    if (requestOpen) setOpen(true);
  }, [requestOpen]);
  const host = useRef<HTMLDivElement>(null),
    opener = useRef<HTMLButtonElement>(null);
  const refresh = useRefresh();
  const held = useRef(new Map<string, TaskLifecycleCommand>());
  const q = useInfiniteQuery({
    queryKey: ["task-recovery", project.id, state],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => client.taskRecovery(project.id, state, pageParam),
    getNextPageParam: (rows) => (rows.length === 100 ? rows.at(-1)?.id : undefined),
    enabled: open,
  });
  const rows = q.data?.pages.flat() ?? [];
  const manage =
    project.capabilities.includes("edit_fields") && project.capabilities.includes("manage_structure");
  const m = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => {
      const cmd = held.current.get(id) ?? {
        commandId: crypto.randomUUID(),
        expectedVersion: version,
        payload: { action: "restore" as const },
      };
      held.current.set(id, cmd);
      return client.taskLifecycle(id, cmd);
    },
    onSuccess: (result) => {
      held.current.delete(result.taskId);
      setError(
        result.state === "archived"
          ? tr("Возвращено из корзины в архив. Чтобы вернуть в работу, восстановите из архива.")
          : tr("Восстановлено в работу"),
      );
      refresh();
    },
    onError: (e, sent) => {
      setError(explain(e, tr("Не удалось восстановить. Повторите.")));
      if (e instanceof ApiError && e.status < 500) {
        held.current.delete(sent.id);
        void q.refetch();
      }
    },
  });
  return (
    <>
      <Button ref={opener} hidden={!!returnFocus} variant="outline" onClick={() => setOpen(true)}>
        <Archive size={14} /> {tr("Архив и корзина")}
      </Button>
      <div ref={host} className="shell-dialog-host" />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={host}
          finalFocus={returnFocus ?? opener}
          className="task-recovery-dialog"
          closeLabel={tr("Закрыть архив и корзину")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Архив и корзина")}</DialogTitle>
            <DialogDescription>
              {tr(
                "Восстановление сохраняет ID, данные и связи. Сначала восстановите родителя. Независимо удалённые задачи останутся в корзине.",
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="task-recovery-tabs">
            <Button
              variant={state === "archived" ? "secondary" : "outline"}
              onClick={() => {
                setState("archived");
                setError("");
              }}
            >
              {tr("Архив")}
            </Button>
            <Button
              variant={state === "deleted" ? "secondary" : "outline"}
              onClick={() => {
                setState("deleted");
                setError("");
              }}
            >
              {tr("Корзина")}
            </Button>
          </div>
          {q.isPending && <p aria-live="polite">{tr("Загружаем задачи…")}</p>}
          {q.isError && (
            <p role="alert">
              {tr("Задачи недоступны.")} <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
            </p>
          )}
          {q.data && !q.isError && (
            <>
              <ul className="task-recovery-list">
                {rows.map((t) => (
                  <li key={t.id}>
                    <div>
                      <b>{t.title}</b>
                      <small>
                        {t.key}
                        {t.parentId ? tr(" · Подзадача") : ""}
                      </small>
                    </div>
                    {state === "archived" && (
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setOpen(false);
                          onOpen(t.key);
                        }}
                      >
                        {tr("Открыть")}
                      </Button>
                    )}
                    {manage && (
                      <Button
                        variant="outline"
                        disabled={m.isPending || Boolean(t.boardArchived)}
                        aria-label={tr("Восстановить {0}", t.title)}
                        onClick={() => m.mutate({ id: t.id, version: t.version })}
                      >
                        <RotateCcw size={14} /> {tr("Восстановить")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {!rows.length && <p>{state === "archived" ? tr("Архив пуст.") : tr("Корзина пуста.")}</p>}
              {q.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={q.isFetchingNextPage}
                  onClick={() => void q.fetchNextPage()}
                >
                  {tr("Ещё задачи")}
                </Button>
              )}
            </>
          )}
          {error && <p role="status">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
