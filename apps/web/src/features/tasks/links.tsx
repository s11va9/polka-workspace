import { tr } from "@polka/ui/locale";
import { useChoiceSearch, useTaskChoices } from "./task-choices.js";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Project, TaskCard, LinkCommand } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { Link2, Plus, X, ExternalLink } from "lucide-react";
import { ShadcnButton as Button, ShadcnInput as Input } from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import "./links.css";
export type LinkDraft = {
  kind: "related" | "blocks" | "page";
  projectId: string;
  targetId: string;
  pending?: LinkCommand | undefined;
};
const statusNames = {
  get todo() {
    return tr("К выполнению");
  },
  get doing() {
    return tr("В работе");
  },
  get done() {
    return tr("Готово");
  },
};
const names = {
  get related() {
    return tr("Связана с");
  },
  get blocks() {
    return tr("Блокирует");
  },
  get page() {
    return tr("Страница");
  },
};
export function TaskLinksPanel({
  card,
  projects,
  canEdit,
  draft,
  onDraft,
  onOpen,
}: {
  card: TaskCard;
  projects: Project[];
  canEdit: boolean;
  draft: LinkDraft | undefined;
  onDraft: (draft: LinkDraft) => void;
  onOpen: (ref: string) => void;
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const held = draft ?? { kind: "related" as const, projectId: card.projectId, targetId: "" };
  const links = useQuery({
    queryKey: ["task-links", card.id],
    queryFn: () => client.taskLinks(card.id),
    refetchInterval: (q) =>
      q.state.data?.links.some((l) => l.target?.type === "task" && l.target.projectId !== card.projectId)
        ? 15000
        : false,
  });
  const search = useChoiceSearch();
  const isPage = held.kind === "page";
  const tasks = useTaskChoices(held.projectId, search.term, canEdit && !isPage);
  const pages = useInfiniteQuery({
    queryKey: ["link-targets", held.projectId, "pages", search.term],
    enabled: canEdit && isPage && !!held.projectId,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => client.pageReferences(held.projectId, pageParam, search.term),
    getNextPageParam: (rows) => (rows.length === 100 ? rows.at(-1)?.id : undefined),
  });
  const targets = isPage ? pages : tasks;
  const choices: { id: string; title: string; key?: string | null }[] = isPage
    ? (pages.data?.pages.flatMap((page) => page.map((item) => ({ id: item.id, title: item.title }))) ?? [])
    : (tasks.data?.pages.flatMap((page) => page.tasks.filter((t) => t.id !== card.id)) ?? []);
  const edit = useMutation({
    mutationFn: (input: LinkCommand) =>
      client.editTaskLinks(
        card.id,
        JSON.parse(JSON.stringify(input)) as Parameters<typeof client.editTaskLinks>[1],
      ),
    onSuccess: (_, sent) => {
      onDraft({ ...held, targetId: sent.payload.action === "add" ? "" : held.targetId, pending: undefined });
      setError("");
      for (const key of ["task-links", "task-card", "tasks", "projects"])
        void cache.invalidateQueries({ queryKey: [key] });
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось изменить связь. Ввод сохранён — повторите.")));
      if (e instanceof ApiError && e.status < 500) {
        onDraft({ ...held, pending: undefined });
        void links.refetch();
      }
    },
  });
  const send = (payload: LinkCommand["payload"]) => {
    const input = held.pending ?? {
      commandId: crypto.randomUUID(),
      expectedVersion: links.data!.version,
      payload,
    };
    onDraft({ ...held, pending: input });
    edit.mutate(input);
  };
  const busy = edit.isPending;
  return (
    <section className="task-links-panel" aria-label={tr("Связи задачи")}>
      <h3>
        <Link2 size={15} /> {tr("Связи")}
      </h3>
      {links.isPending && <p aria-live="polite">{tr("Загружаем связи…")}</p>}
      {links.isError && (
        <p role="alert">
          {tr("Связи недоступны.")} <Button onClick={() => void links.refetch()}>{tr("Повторить")}</Button>
        </p>
      )}
      {links.data && !links.isError && (
        <>
          <ul>
            {links.data.links.map((l) => (
              <li key={l.id}>
                <span className="task-link-kind">
                  {l.kind === "blocks"
                    ? l.direction === "incoming"
                      ? tr("Предшественник")
                      : tr("Следующая задача")
                    : names[l.kind]}
                </span>
                {l.target ? (
                  l.target.type === "task" ? (
                    <Button variant="link" onClick={() => onOpen(l.target!.key ?? l.target!.id)}>
                      {l.target.key} · {l.target.title}
                    </Button>
                  ) : (
                    <a href={`/?page=${encodeURIComponent(l.target.id)}`}>
                      <ExternalLink size={13} />
                      {l.target.title}
                    </a>
                  )
                ) : (
                  <span className="task-field-hint">
                    {l.kind === "page" ? tr("Недоступная страница") : tr("Недоступная задача")}
                  </span>
                )}
                {l.target?.type === "task" && l.target.status && (
                  <span className="task-link-status" data-status={l.target.status}>
                    {statusNames[l.target.status]}
                  </span>
                )}
                {canEdit && l.direction === "outgoing" && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy || Boolean(held.pending)}
                    aria-label={tr("Удалить связь")}
                    onClick={() => send({ action: "remove", linkId: l.id })}
                  >
                    <X size={14} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {canEdit && (
            <details className="task-link-create" open={Boolean(held.targetId || held.pending || error)}>
              <summary>{tr("Новая связь")}</summary>
              <form
                aria-label={tr("Новая связь")}
                onSubmit={(e) => {
                  e.preventDefault();
                  if (held.targetId) send({ action: "add", kind: held.kind, targetId: held.targetId });
                }}
              >
                <label>
                  {tr("Тип связи")}
                  <select
                    aria-label={tr("Тип связи")}
                    value={held.kind}
                    disabled={busy || Boolean(held.pending)}
                    onChange={(e) =>
                      onDraft({ ...held, kind: e.target.value as LinkDraft["kind"], targetId: "" })
                    }
                  >
                    {Object.entries(names).map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {tr("Проект цели")}
                  <select
                    aria-label={tr("Проект цели")}
                    value={held.projectId}
                    disabled={busy || Boolean(held.pending)}
                    onChange={(e) => onDraft({ ...held, projectId: e.target.value, targetId: "" })}
                  >
                    {projects
                      .filter((p) => !p.archived)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="task-link-wide">
                  {isPage ? tr("Найти документ по названию") : tr("Найти задачу по названию или номеру")}
                  <Input
                    value={search.input}
                    maxLength={160}
                    disabled={busy || Boolean(held.pending)}
                    onChange={(e) => {
                      search.setInput(e.target.value);
                      onDraft({ ...held, targetId: "" });
                    }}
                  />
                </label>
                <label className="task-link-wide">
                  {held.kind === "page" ? tr("Страница") : tr("Задача")}
                  <select
                    aria-label={tr("Цель связи")}
                    value={held.targetId}
                    disabled={busy || Boolean(held.pending) || search.settling || !targets.isSuccess}
                    onChange={(e) => onDraft({ ...held, targetId: e.target.value })}
                  >
                    <option value="">{targets.isPending ? tr("Загружаем…") : tr("Выберите цель")}</option>
                    {!targets.isError &&
                      choices.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.key ? `${t.key} · ` : ""}
                          {t.title}
                        </option>
                      ))}
                  </select>
                </label>
                {targets.isError && (
                  <p role="alert">
                    {tr("Цели недоступны.")}{" "}
                    <Button type="button" onClick={() => void targets.refetch()}>
                      {tr("Повторить")}
                    </Button>
                  </p>
                )}
                {targets.hasNextPage && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={targets.isFetchingNextPage}
                    onClick={() => void targets.fetchNextPage()}
                  >
                    {tr("Ещё результаты")}
                  </Button>
                )}
                {targets.isSuccess && !search.settling && !choices.length && (
                  <p className="task-field-hint">{tr("Подходящих объектов не найдено.")}</p>
                )}
                <Button
                  type="submit"
                  variant="outline"
                  disabled={busy || !held.targetId || Boolean(held.pending)}
                >
                  <Plus size={13} /> {tr("Добавить связь")}
                </Button>
              </form>
            </details>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="task-card-error">
          {error}
        </p>
      )}
      {held.pending && !busy && (
        <Button variant="outline" onClick={() => edit.mutate(held.pending!)}>
          {tr("Повторить команду связи")}
        </Button>
      )}
    </section>
  );
}
