import { currentLanguage, tr } from "@polka/ui/locale";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import { PersonalStateSchema, type Project } from "@polka/contracts";
import {
  Star,
  Clock,
  BriefcaseBusiness,
  FileText,
  Circle,
  CircleDot,
  CheckCircle2,
  CalendarDays,
  PanelRightOpen,
} from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { BoardJump } from "../views/board/jump.js";
import { formatCount, formatShortDate } from "../shared/format.js";

export function usePersonal(me: string) {
  return useQuery({ queryKey: ["personal", me], queryFn: () => client.personalItems(), enabled: !!me });
}
export function MarkRecent({ me, kind, id }: { me: string; kind: "task" | "project" | "page"; id: string }) {
  const cache = useQueryClient();
  useEffect(() => {
    void client
      .setPersonal({ commandId: crypto.randomUUID(), payload: { kind, id, action: "recent" } })
      .then(() => cache.invalidateQueries({ queryKey: ["personal", me] }))
      .catch(() => {});
  }, [me, kind, id, cache]);
  return null;
}
export function FavoriteButton({
  me,
  kind,
  id,
}: {
  me: string;
  kind: "task" | "project" | "page";
  id: string;
}) {
  const q = usePersonal(me),
    cache = useQueryClient();
  type Command = Parameters<typeof client.setPersonal>[0];
  const storageKey = `polka.favorite.pending.${me}.${kind}.${id}`;
  const [held, setHeld] = useState<Command | undefined>(() => {
      try {
        const v = PersonalStateSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
        return v.success && v.data.payload.kind === kind && v.data.payload.id === id ? v.data : undefined;
      } catch {
        return undefined;
      }
    }),
    [error, setError] = useState("");
  const remember = (cmd: Command | undefined) => {
    setHeld(cmd);
    try {
      if (cmd) sessionStorage.setItem(storageKey, JSON.stringify(cmd));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* The in-memory command remains retryable. */
    }
  };
  const favorite = q.data?.some((x) => x.kind === kind && x.id === id && x.favorite) ?? false;
  const m = useMutation({
    mutationFn: (cmd: Command) => client.setPersonal(cmd),
    onSuccess: () => {
      remember(undefined);
      setError("");
      void cache.invalidateQueries({ queryKey: ["personal", me] });
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось сохранить избранное. Повторите.")));
      if (e instanceof ApiError && e.status < 500) remember(undefined);
    },
  });
  return (
    <span className="favorite-control">
      <Button
        variant="ghost"
        size="icon"
        aria-label={
          held
            ? tr("Повторить изменение избранного")
            : favorite
              ? tr("Убрать из избранного")
              : tr("Добавить в избранное")
        }
        aria-pressed={favorite}
        disabled={m.isPending || q.isPending || q.isError}
        onClick={() => {
          const cmd = held ?? {
            commandId: crypto.randomUUID(),
            payload: { kind, id, action: favorite ? ("unfavorite" as const) : ("favorite" as const) },
          };
          remember(cmd);
          m.mutate(cmd);
        }}
      >
        <Star size={16} fill={favorite ? "currentColor" : "none"} />
      </Button>
      {error && (
        <span role="alert" className="favorite-error">
          {error}
        </span>
      )}
    </span>
  );
}
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const workStatus = {
  todo: {
    icon: Circle,
    get label() {
      return tr("Открыта");
    },
  },
  doing: {
    icon: CircleDot,
    get label() {
      return tr("В работе");
    },
  },
  done: {
    icon: CheckCircle2,
    get label() {
      return tr("Завершена");
    },
  },
};
const emptyWork = {
  get assigned() {
    return tr("Нет назначенных вам задач");
  },
  get created() {
    return tr("В этой выборке нет созданных вами задач");
  },
  get following() {
    return tr("В этой выборке нет задач под наблюдением");
  },
  get today() {
    return tr("На сегодня сроков нет");
  },
  get overdue() {
    return tr("Просроченных задач нет");
  },
  get all() {
    return tr("Все ваши задачи выполнены");
  },
};
export function MyWork({
  me,
  projects,
  onOpen,
  onProject,
  onOpenProjects,
}: {
  me: string;
  projects: Project[];
  onOpen: (ref: string) => void;
  onProject: (id: string) => void;
  onOpenProjects: () => void;
}) {
  const [mode, setMode] = useState<"assigned" | "created" | "following" | "today" | "overdue" | "all">(
      "assigned",
    ),
    [done, setDone] = useState(false),
    [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const date = today(),
    cursor = cursors.at(-1);
  const q = useQuery({
    queryKey: ["my-work", me, mode, done, date, cursor],
    queryFn: () => client.myWork({ mode, today: date, includeDone: done, ...(cursor ? { cursor } : {}) }),
  });
  const showingEverything = mode === "all" && done;
  const allWork = useQuery({
    queryKey: ["my-work", me, "all", true, date, undefined],
    queryFn: () => client.myWork({ mode: "all", today: date, includeDone: true }),
    enabled: !showingEverything && q.isSuccess && q.data.total === 0,
  });
  const totalWork = showingEverything ? q.data?.total : allWork.data?.total;
  const dateFilter = mode === "today" || mode === "overdue";
  const labels = {
    assigned: tr("Назначенные мне"),
    created: tr("Созданные мной"),
    following: tr("Наблюдаемые"),
    today: tr("Сегодня"),
    overdue: tr("Просрочено"),
    all: tr("Вся моя работа"),
  };
  return (
    <section className="my-work" aria-label={tr("Моя работа")}>
      <div className="my-work-filters">
        <select
          aria-label={tr("Задачи моей работы")}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as typeof mode);
            setCursors([undefined]);
          }}
        >
          {Object.entries(labels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <label>
          <input
            type="checkbox"
            checked={done}
            onChange={(e) => {
              setDone(e.target.checked);
              setCursors([undefined]);
            }}
          />
          {tr("Включая выполненные")}
        </label>
        <span>{q.data ? formatCount(q.data.total, "task") : "…"}</span>
      </div>
      {q.isPending && <p role="status">{tr("Загружаем вашу работу…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Список изменился или недоступен.")}{" "}
          <Button
            onClick={() => {
              setCursors([undefined]);
              void q.refetch();
            }}
          >
            {tr("Обновить")}
          </Button>
        </p>
      )}
      {q.data && !q.isError && (
        <div className="my-work-list">
          {q.data.tasks.map((t) => {
            const { icon: StatusIcon, label } = workStatus[t.status];
            const column = t.columnId ? q.data.columnNames?.[t.columnId] : undefined;
            return (
              <article className="my-work-row" key={t.id}>
                <span className={`my-work-dot ${t.status}`} role="img" aria-label={label} title={label}>
                  <StatusIcon size={18} aria-hidden="true" />
                </span>
                <div>
                  <button className="my-work-title" onClick={() => onOpen(t.key)}>
                    {t.title}
                  </button>
                  <div className="my-work-placement">
                    <button className="my-work-project" onClick={() => onProject(t.projectId)}>
                      <BriefcaseBusiness size={12} aria-hidden="true" />
                      {projects.find((p) => p.id === t.projectId)?.name ?? tr("Проект")}
                    </button>
                    {column && <span className="my-work-column">{column}</span>}
                  </div>
                </div>
                {t.priority !== "none" && (
                  <span className={`task-priority ${t.priority}`}>
                    {{ low: tr("Низкий"), medium: tr("Средний"), high: tr("Высокий") }[t.priority]}
                  </span>
                )}
                {t.dueDate && (
                  <span className="my-work-date" data-overdue={t.status !== "done" && t.dueDate < date}>
                    <CalendarDays size={13} />
                    <time dateTime={t.dueDate}>{formatShortDate(t.dueDate)}</time>
                  </span>
                )}
                <span className="my-work-actions">
                  <Button
                    variant="ghost"
                    size="icon"
                    title={tr("Открыть сведения")}
                    aria-label={tr("Открыть сведения: {0}", t.title)}
                    onClick={() => onOpen(t.key)}
                  >
                    <PanelRightOpen size={16} aria-hidden="true" />
                  </Button>
                  <BoardJump task={t} />
                </span>
                <FavoriteButton me={me} kind="task" id={t.id} />
              </article>
            );
          })}
          {q.data.total === 0 && (
            <div className="shell-state my-work-empty">
              <CheckCircle2 size={28} aria-hidden="true" />
              {totalWork === 0 ? (
                <>
                  <p>{tr("Здесь пока нет задач.")}</p>
                  <small>
                    {tr("Здесь появятся созданные вами задачи и те, где вы исполнитель или наблюдатель.")}
                  </small>
                  <Button onClick={onOpenProjects}>
                    <BriefcaseBusiness size={16} aria-hidden="true" />
                    {tr("Открыть проекты")}
                  </Button>
                </>
              ) : totalWork !== undefined || allWork.isError ? (
                <>
                  <p>{emptyWork[mode]}</p>
                  <Button
                    onClick={() => {
                      setMode(dateFilter ? "assigned" : "all");
                      setDone(true);
                      setCursors([undefined]);
                    }}
                  >
                    {dateFilter ? tr("Все назначенные") : tr("Вся моя работа")}
                  </Button>
                </>
              ) : (
                <p role="status">{tr("Загружаем вашу работу…")}</p>
              )}
            </div>
          )}
        </div>
      )}
      {(cursors.length > 1 || q.data?.nextCursor) && (
        <div className="table-pagination">
          <Button
            variant="outline"
            disabled={cursors.length < 2}
            onClick={() => setCursors((c) => c.slice(0, -1))}
          >
            {tr("Назад")}
          </Button>
          <Button
            variant="outline"
            disabled={!q.data?.nextCursor || q.isFetching || q.isError}
            onClick={() => setCursors((c) => [...c, q.data!.nextCursor!])}
          >
            {tr("Следующая страница")}
          </Button>
        </div>
      )}
    </section>
  );
}
export function PersonalShelf({
  me,
  onOpen,
  onProject,
  onPage,
}: {
  me: string;
  onOpen: (ref: string) => void;
  onProject: (id: string) => void;
  onPage: (id: string) => void;
}) {
  const q = usePersonal(me),
    [recent, setRecent] = useState(false);
  const items = (q.data ?? [])
    .filter((i) => (recent ? i.recentAt : i.favorite))
    .sort((a, b) =>
      recent
        ? (b.recentAt ?? "").localeCompare(a.recentAt ?? "")
        : a.title.localeCompare(b.title, currentLanguage()),
    );
  return (
    <section aria-label={tr("Избранное и недавние")}>
      <div className="personal-tabs">
        <Button
          variant={recent ? "ghost" : "outline"}
          aria-pressed={!recent}
          onClick={() => setRecent(false)}
        >
          <Star size={15} />
          {tr("Избранное")}
        </Button>
        <Button variant={recent ? "outline" : "ghost"} aria-pressed={recent} onClick={() => setRecent(true)}>
          <Clock size={15} />
          {tr("Недавние")}
        </Button>
        <span>{formatCount(items.length, "object")}</span>
      </div>
      {q.isPending && <p role="status">{tr("Загружаем полку…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Не удалось загрузить.")} <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
        </p>
      )}
      {q.isSuccess && (
        <div className="personal-grid">
          {items.map((i) => (
            <article className="personal-card" key={i.kind + i.id}>
              <button
                onClick={() =>
                  i.kind === "task"
                    ? onOpen(i.key ?? i.id)
                    : i.kind === "project"
                      ? onProject(i.id)
                      : onPage(i.id)
                }
              >
                {i.kind === "project" ? (
                  <BriefcaseBusiness size={20} />
                ) : i.kind === "page" ? (
                  <FileText size={20} />
                ) : (
                  <CheckCircle2 size={20} />
                )}
                <b>{i.title}</b>
                <small>{{ project: tr("Проект"), task: tr("Задача"), page: tr("Документ") }[i.kind]}</small>
              </button>
              <FavoriteButton me={me} kind={i.kind} id={i.id} />
            </article>
          ))}
          {!items.length && (
            <div className="shell-state">
              <Star size={28} />
              <p>{recent ? tr("Вы ещё не открывали объекты.") : tr("Избранное пока пусто.")}</p>
              <small>{tr("Нажмите звезду в проекте или карточке задачи.")}</small>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
