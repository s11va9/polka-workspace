import { formatDay, localDateFormat, tr } from "@polka/ui/locale";
import { adjacentTasks, connectionPath, dependencyChains } from "./chains.js";
import { ScheduleOverviewPanel } from "./overview.js";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { taskProgress } from "../../shared/format.js";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarDays,
  CircleHelp,
  ChartGantt,
  Check,
  List,
  LocateFixed,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Link2,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Popover,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@polka/ui/shadcn";
import {
  LinkCommandSchema,
  type Task,
  type Project,
  type QuerySpec,
  type GanttDependency,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import { useBoardRefresh } from "../../views/board/management.js";
import { useChoiceSearch, useTaskChoices } from "../../tasks/task-choices.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import { DateEdit } from "../dates/date-edit.js";
import "./gantt.css";
import { shift, span as gap, day } from "../dates/day.js";
const shortDate = localDateFormat({ day: "numeric", month: "short", timeZone: "UTC" });
const monthYear = localDateFormat({ month: "long", year: "numeric", timeZone: "UTC" });
const shortMonth = localDateFormat({ month: "short", timeZone: "UTC" });
const dateLabel = (date: string) => shortDate.format(day(date));
// Locale date ordering differs across engines; task commands require ISO calendar dates.
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const states = {
  get satisfied() {
    return tr("Сроки согласованы");
  },
  get violated() {
    return tr("Конфликт FS: следующая задача начинается до окончания предыдущей");
  },
  get undated() {
    return tr("Недостаточно дат для проверки");
  },
  get restricted() {
    return tr("Связанная задача недоступна");
  },
};
export function GanttView({
  project,
  boardId,
  spec,
  onOpen,
}: {
  project: Project;
  boardId: string;
  spec: QuerySpec;
  onOpen: (id: string) => void;
}) {
  const [hovered, setHovered] = useState<string>();
  const [focused, setFocused] = useState<string>();
  const [mode, setMode] = useState<"detail" | "project" | "week">("detail");
  const [focus, setFocus] = useState<{ id: string; title: string } | null>(null);
  const [from, setFrom] = useState(() => localToday()),
    [zoom, setZoom] = useState<"day" | "week" | "month">("week"),
    [compact, setCompact] = useState(false),
    [weekWidth, setWeekWidth] = useState(16),
    [actions, setActions] = useState<Task | null>(null),
    [mobileView, setMobileView] = useState<"timeline" | "list">("timeline"),
    [cursor, setCursor] = useState<string | undefined>(),
    [editing, setEditing] = useState<Task | null>(null),
    [link, setLink] = useState<{ task: Task; removeId?: string } | null>(null);
  const host = useRef<HTMLDivElement>(null),
    refresh = useBoardRefresh(),
    width = { day: 32, week: weekWidth, month: 7 }[zoom];
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const measure = () => {
      const compact = element.clientWidth <= 820;
      setCompact(compact);
      setWeekWidth(compact ? 16 : Math.max(12, Math.min(24, Math.floor((element.clientWidth - 272) / 60))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const showList = compact && mobileView === "list";
  const modes = [
    ["detail", tr("Подробный план")],
    ["project", tr("Весь проект")],
    ["week", tr("По исполнителям")],
  ] as const;
  const changeMode = (next: typeof mode) => {
    setMode(next);
    setFocus(null);
    setCursor(undefined);
  };
  const key = JSON.stringify([project.id, boardId, spec, focus ? from : null]);
  const previousKey = useRef(key);
  // A changed source/filter resets pagination synchronously; never bind an old cursor to a new query.
  if (previousKey.current !== key) {
    previousKey.current = key;
    if (cursor) setCursor(undefined);
  }
  const to = from > "2199-11-01" ? "2199-12-31" : shift(from, 59);
  const q = useQuery({
    queryKey: ["task-query", project.id, boardId, "gantt", spec, cursor, focus ? from : null],
    enabled: mode === "detail",
    queryFn: () =>
      client.ganttTasks(project.id, {
        ...(focus ? { window: { from, to } } : { boardId }),
        spec,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      }),
  });
  const page = q.isError ? undefined : q.data,
    tasks = page?.tasks ?? [],
    edges = page?.dependencies ?? [],
    chains = useMemo(() => dependencyChains(edges), [edges]),
    traced = hovered ?? focused,
    neighbours = adjacentTasks(edges, traced),
    days = gap(from, to) + 1,
    canEdit = project.capabilities.includes("edit_fields") && !project.archived,
    rowHeight = 58,
    byId = new Map(tasks.map((t, i) => [t.id, { task: t, index: i }]));
  const chainMarker = (id: string) => {
    const chain = chains.get(id);
    return (
      chain && (
        <span
          className="gantt-chain-mark"
          role="img"
          aria-label={tr("Цепочка {0}", chain.index)}
          title={tr("Цепочка зависимостей {0}", chain.index)}
        >
          <Link2 size={14} aria-hidden="true" />
        </span>
      )
    );
  };
  const position = (t: {
    startDate?: string | null | undefined;
    dueDate: string | null;
    milestone?: boolean | undefined;
  }) => {
    if (!t.dueDate) return null;
    const start = t.startDate ?? t.dueDate,
      a = gap(from, start),
      b = gap(from, t.dueDate);
    if (b < 0 || a >= days) return null;
    return {
      left: Math.max(a, 0) * width,
      size: (Math.min(b, days - 1) - Math.max(a, 0) + 1) * width,
      start,
      end: t.dueDate,
    };
  };
  const tickStep = zoom === "day" ? 1 : zoom === "week" ? 7 : 14;
  const months: { start: string; offset: number; length: number }[] = [];
  for (let i = 0; i < days; i++) {
    const date = shift(from, i),
      last = months.at(-1);
    if (!last || date.endsWith("-01")) months.push({ start: date, offset: i, length: 1 });
    else last.length++;
  }
  const positions = new Map(tasks.map((task) => [task.id, position(task)]));
  const todayOffset = gap(from, localToday());
  const nearest = tasks.some((t) => !!positions.get(t.id))
    ? undefined
    : tasks
        .filter((t) => t.dueDate)
        .reduce<Task | undefined>((closest, t) => {
          const distance = (task: Task) =>
            task.dueDate! < from ? gap(task.dueDate!, from) : gap(to, task.startDate ?? task.dueDate!);
          return !closest || distance(t) < distance(closest) ? t : closest;
        }, undefined);
  const move = (n: number) => {
    const d = shift(from, n);
    setFrom(d < "2000-01-01" ? "2000-01-01" : d > "2199-12-31" ? "2199-12-31" : d);
  };
  const geometry = (e: GanttDependency) => {
    if (!e.from || !e.to) return null;
    const a = byId.get(e.from.id),
      b = byId.get(e.to.id);
    if (!a || !b) return null;
    const p = positions.get(a.task.id),
      n = positions.get(b.task.id);
    if (!p || !n) return null;
    return connectionPath({ ...p, index: a.index }, { ...n, index: b.index }, rowHeight, days * width);
  };
  const viewSwitch = (
    <div className="gantt-view-switch" role="group" aria-label={tr("Обзор расписания")}>
      {compact ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            {modes.find(([id]) => id === mode)?.[1]} <ChevronDown size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" container={host}>
            <DropdownMenuRadioGroup value={mode}>
              {modes.map(([id, label]) => (
                <DropdownMenuRadioItem key={id} value={id} closeOnClick onClick={() => changeMode(id)}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        modes.map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={mode === id ? "secondary" : "ghost"}
            aria-pressed={mode === id}
            onClick={() => changeMode(id)}
          >
            {label}
          </Button>
        ))
      )}
      {compact && mode === "detail" && (
        <div className="gantt-mobile-mode" role="group" aria-label={tr("Отображение плана")}>
          <Button
            variant={showList ? "ghost" : "secondary"}
            aria-label={tr("Шкала")}
            title={tr("Шкала")}
            aria-pressed={!showList}
            onClick={() => setMobileView("timeline")}
          >
            <ChartGantt size={16} />
            <span>{tr("Шкала")}</span>
          </Button>
          <Button
            variant={showList ? "secondary" : "ghost"}
            aria-label={tr("Список задач")}
            title={tr("Список задач")}
            aria-pressed={showList}
            onClick={() => setMobileView("list")}
          >
            <List size={16} />
            <span>{tr("Список")}</span>
          </Button>
        </div>
      )}
    </div>
  );
  return (
    <div
      className="gantt-workspace"
      ref={host}
      aria-label={tr("Гантт задач")}
      data-mobile-view={showList ? "list" : "timeline"}
      data-compact={compact}
    >
      {mode !== "detail" ? (
        <ScheduleOverviewPanel
          key={project.id + ":" + mode}
          projectId={project.id}
          spec={spec}
          mode={mode}
          anchor={from}
          viewSwitch={viewSwitch}
          onOpen={onOpen}
          onDrill={(task) => {
            setFocus({ id: task.id, title: task.title });
            setCursor(undefined);
            setMode("detail");
            setMobileView("timeline");
            setZoom("week");
            setFrom(shift(task.end, -29) < "2000-01-01" ? "2000-01-01" : shift(task.end, -29));
          }}
        />
      ) : (
        <>
          <div className="gantt-toolbar">
            {viewSwitch}
            {!showList && (
              <>
                <div className="gantt-period" role="group" aria-label={tr("Период Гантта")}>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("Предыдущий период Гантта")}
                    onClick={() => move(-30)}
                    disabled={from === "2000-01-01"}
                  >
                    <ChevronLeft size={16} />
                  </Button>
                  <div className="gantt-start-date">
                    <TaskDateField
                      label={tr("Начало шкалы Гантта")}
                      calendarButtonLabel={tr("Выбрать начало шкалы")}
                      value={from}
                      onChange={(value) => value && setFrom(value)}
                    />
                  </div>
                  <time dateTime={to}>— {formatDay(to)}</time>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={tr("Следующий период Гантта")}
                    onClick={() => move(30)}
                    disabled={from === "2199-12-31"}
                  >
                    <ChevronRight size={16} />
                  </Button>
                </div>
                <div className="gantt-zoom" role="group" aria-label={tr("Масштаб Гантта")}>
                  {(
                    [
                      ["day", tr("Дни")],
                      ["week", tr("Недели")],
                      ["month", tr("Месяцы")],
                    ] as const
                  ).map(([v, name]) => (
                    <Button
                      key={v}
                      variant={zoom === v ? "secondary" : "ghost"}
                      aria-pressed={zoom === v}
                      aria-label={name}
                      title={name}
                      onClick={() => setZoom(v)}
                    >
                      <span>{name}</span>
                      <span aria-hidden="true">{name[0]}</span>
                    </Button>
                  ))}
                </div>

                <div className="gantt-tools">
                  {nearest && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={tr("К ближайшей задаче")}
                      title={tr("К ближайшей задаче")}
                      onClick={() => setFrom(nearest.startDate ?? nearest.dueDate!)}
                    >
                      <LocateFixed size={16} />
                    </Button>
                  )}
                  <Popover.Root>
                    <Popover.Trigger
                      render={<Button variant="ghost" size="icon" />}
                      aria-label={tr("Как читать план")}
                      title={tr("Как читать план")}
                    >
                      <CircleHelp size={17} />
                    </Popover.Trigger>
                    <Popover.Portal container={host}>
                      <Popover.Positioner
                        align="end"
                        sideOffset={6}
                        collisionPadding={8}
                        className="gantt-help-positioner"
                      >
                        <Popover.Popup className="gantt-help" aria-label={tr("Как читать план")}>
                          <strong>{tr("Как читать план")}</strong>
                          <p className="gantt-key">
                            <span data-chain="blue" />
                            <span data-chain="teal" />
                            <span data-chain="violet" />
                            {tr("Цепочки зависимостей")}
                          </p>
                          <p className="gantt-key">
                            <span data-chain="single" />
                            {tr("Без видимых связей")}
                          </p>
                          <p>
                            {tr(
                              "У задач одной цепочки одинаковый цвет и значок связи. Галочка отмечает завершённые задачи.",
                            )}
                          </p>
                          <p>
                            {tr(
                              "Стрелка указывает на следующую задачу. Наведите курсор на строку или выберите её клавишей Tab, чтобы выделить ближайшие связи.",
                            )}
                          </p>
                          <p>
                            {tr(
                              "Первый и последний день входят в срок задачи. При изменении плана даты связанных задач нужно перенести вручную.",
                            )}
                          </p>
                        </Popover.Popup>
                      </Popover.Positioner>
                    </Popover.Portal>
                  </Popover.Root>
                </div>
              </>
            )}
          </div>
          {focus && (
            <p className="gantt-focus">
              {tr("Период вехи · Все доски проекта")}{" "}
              <Button variant="link" size="sm" onClick={() => onOpen(focus.id)}>
                {focus.title}
              </Button>
            </p>
          )}
          {q.isPending && <p role="status">{tr("Загружаем план…")}</p>}
          {q.isError && (
            <p role="alert">
              {explain(q.error, tr("План недоступен"))}{" "}
              <Button
                variant="outline"
                onClick={() => {
                  setCursor(undefined);
                  void q.refetch();
                }}
              >
                {tr("Обновить план")}
              </Button>
            </p>
          )}
          {page && (
            <>
              {page.total > 100 && (
                <div className="gantt-pagination">
                  <span className="gantt-note">{taskProgress(tasks.length, page.total)}</span>
                  <Button variant="ghost" disabled={!cursor} onClick={() => setCursor(undefined)}>
                    {tr("Начало списка")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!page.nextCursor || q.isFetching}
                    onClick={() => setCursor(page.nextCursor ?? undefined)}
                  >
                    {tr("Следующие 100 задач")}
                  </Button>
                </div>
              )}
              {page.dependenciesTruncated && (
                <p role="alert">
                  {tr(
                    "Показаны первые 1000 связей этой страницы. Сузьте фильтры, чтобы проверить остальные.",
                  )}
                </p>
              )}
              {tasks.length === 0 ? (
                <p>{tr("В этом представлении нет задач.")}</p>
              ) : !showList ? (
                <div
                  className="gantt-scroll"
                  tabIndex={0}
                  aria-label={tr("Шкала плана, горизонтальная прокрутка")}
                >
                  <div
                    className="gantt-grid"
                    style={{ width: `calc(var(--gantt-label-width) + ${days * width}px)` }}
                  >
                    <div className="gantt-scale">
                      <strong>
                        {tr("Задача")}
                        {page.total <= 100 && (focus || spec.all.length > 0 || spec.any.length > 0) && (
                          <small className="gantt-note">{taskProgress(tasks.length, page.total)}</small>
                        )}
                      </strong>
                      <div className="gantt-ruler" style={{ width: days * width }}>
                        {months.map(({ start, offset, length }) => (
                          <span
                            key={start}
                            className="gantt-scale-month"
                            style={{ left: offset * width, width: length * width }}
                            title={monthYear.format(day(start))}
                          >
                            {length * width >= 110 ? (
                              monthYear.format(day(start))
                            ) : (
                              <>
                                <span className="sr-only">{monthYear.format(day(start))}</span>
                                <span aria-hidden="true">
                                  {length * width >= 45 && shortMonth.format(day(start))}
                                  {length * width >= 64 && " " + start.slice(0, 4)}
                                </span>
                              </>
                            )}
                          </span>
                        ))}
                        {Array.from({ length: Math.ceil(days / tickStep) }, (_, i) => {
                          const index = i * tickStep,
                            date = shift(from, index);
                          return (
                            <span className="gantt-scale-tick" key={date} style={{ left: index * width }}>
                              {zoom === "day" ? date.slice(8, 10) : dateLabel(date)}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                    <div
                      className="gantt-rows"
                      style={{ height: tasks.length * rowHeight }}
                      onPointerLeave={() => setHovered(undefined)}
                      onBlurCapture={() => setFocused(undefined)}
                    >
                      {tasks.map((t) => {
                        const p = positions.get(t.id);
                        return (
                          <div
                            className="gantt-row"
                            data-adjacent={neighbours.has(t.id) || undefined}
                            onPointerEnter={(event) => {
                              if (event.pointerType !== "touch") setHovered(t.id);
                            }}
                            onFocusCapture={(event) => {
                              if (event.target.matches(":focus-visible")) {
                                setHovered(undefined);
                                setFocused(t.id);
                              }
                            }}
                            data-chain={chains.get(t.id)?.tone ?? "single"}
                            style={{ height: rowHeight }}
                            key={t.id}
                          >
                            <div className="gantt-label">
                              <button className="gantt-title" onClick={() => onOpen(t.id)} title={t.title}>
                                {t.milestone ? "◆ " : ""}
                                {t.title}
                                {chainMarker(t.id)}
                              </button>
                              {canEdit &&
                                (compact ? (
                                  <Button
                                    className="gantt-row-actions"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={tr("Действия задачи {0}", t.title)}
                                    onClick={() => setActions(t)}
                                  >
                                    <MoreHorizontal size={16} />
                                  </Button>
                                ) : (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={tr("Даты: {0}", t.title)}
                                      onClick={() => setEditing(t)}
                                    >
                                      <CalendarDays size={14} />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={tr("FS-связь: {0}", t.title)}
                                      onClick={() => setLink({ task: t })}
                                    >
                                      <Link2 size={14} />
                                    </Button>
                                  </>
                                ))}
                            </div>
                            <div
                              className="gantt-track"
                              style={{ width: days * width, backgroundSize: `${width}px 100%` }}
                            >
                              {p ? (
                                <button
                                  className={`gantt-bar ${t.milestone ? "gantt-milestone" : ""}`}
                                  data-state={t.status}
                                  style={{
                                    left: p.left,
                                    width: t.milestone ? Math.max(12, width) : Math.max(6, p.size),
                                  }}
                                  aria-label={`${t.milestone ? tr("Веха") : tr("Период")}: ${t.title}, ${p.start} — ${p.end}`}
                                  title={`${p.start} — ${p.end}${chains.has(t.id) ? tr(" · Цепочка ") + chains.get(t.id)!.index : ""}${t.status === "done" ? tr(" · Готово") : ""}`}
                                  onClick={() => onOpen(t.id)}
                                >
                                  {t.milestone ? (
                                    "◆"
                                  ) : t.status === "done" && p.size >= 16 ? (
                                    <Check size={13} aria-hidden="true" />
                                  ) : null}
                                </button>
                              ) : t.dueDate ? (
                                <button
                                  type="button"
                                  className="gantt-no-date gantt-jump-period"
                                  aria-label={tr("Показать период задачи {0}", t.title)}
                                  title={tr("Перейти к периоду на шкале")}
                                  onClick={() => setFrom(t.startDate ?? t.dueDate!)}
                                >
                                  {t.dueDate < from ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
                                  {dateLabel(t.startDate ?? t.dueDate)} — {dateLabel(t.dueDate)}
                                </button>
                              ) : (
                                <span className="gantt-no-date">{tr("Даты не заданы")}</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      {todayOffset >= 0 && todayOffset < days && (
                        <div
                          className="gantt-today-line"
                          aria-hidden="true"
                          style={{
                            left: `calc(var(--gantt-label-width) + ${(todayOffset + 0.5) * width}px)`,
                          }}
                        />
                      )}
                      <svg
                        className="gantt-arrows"
                        data-tracing={neighbours.size > 0 || undefined}
                        width={days * width}
                        height={tasks.length * rowHeight}
                        aria-hidden="true"
                      >
                        <defs>
                          <marker
                            id="gantt-arrow"
                            viewBox="0 0 8 8"
                            refX="7"
                            refY="4"
                            markerWidth="5"
                            markerHeight="5"
                            orient="auto-start-reverse"
                          >
                            <path d="M0 0 L8 4 L0 8Z" fill="context-stroke" />
                          </marker>
                        </defs>
                        {edges.map((e) => {
                          const d = geometry(e);
                          return d ? (
                            <path
                              key={e.id}
                              d={d}
                              fill="none"
                              data-direct={
                                (!!traced && (e.from?.id === traced || e.to?.id === traced)) || undefined
                              }
                              data-conflict={e.state === "violated" || undefined}
                              data-chain={e.from && chains.get(e.from.id)?.tone}
                              stroke={
                                e.state === "violated"
                                  ? "var(--ui-destructive)"
                                  : "var(--chain-color, #74879a)"
                              }
                              strokeWidth="1.5"
                              markerEnd="url(#gantt-arrow)"
                            />
                          ) : null;
                        })}
                      </svg>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="gantt-mobile-list">
                  {tasks.map((t) => (
                    <article key={t.id} data-chain={chains.get(t.id)?.tone ?? "single"}>
                      <button className="gantt-title" onClick={() => onOpen(t.id)}>
                        {t.milestone ? "◆ " : ""}
                        {t.title}
                        {chainMarker(t.id)}
                      </button>
                      <p>
                        {t.dueDate
                          ? `${dateLabel(t.startDate ?? t.dueDate)} — ${dateLabel(t.dueDate)}`
                          : tr("Даты не заданы")}
                      </p>
                      {canEdit && (
                        <div className="gantt-controls">
                          <Button
                            variant="outline"
                            aria-label={tr("Даты: {0}", t.title)}
                            onClick={() => setEditing(t)}
                          >
                            <CalendarDays size={14} /> {tr("Даты")}
                          </Button>
                          <Button
                            variant="ghost"
                            aria-label={tr("FS-связь: {0}", t.title)}
                            onClick={() => setLink({ task: t })}
                          >
                            <Link2 size={14} /> {tr("Связь")}
                          </Button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
              <section className="gantt-dependencies" aria-label={tr("FS-зависимости")}>
                <h3>
                  {tr("Зависимости FS")} <span>{edges.length}</span>
                </h3>
                {edges.length === 0 ? (
                  <p className="gantt-note">{tr("Связей для задач этой страницы пока нет.")}</p>
                ) : (
                  edges.map((e) => (
                    <article key={e.id} data-state={e.state}>
                      <div>
                        <p>
                          {e.from ? (
                            <button onClick={() => onOpen(e.from!.id)}>{e.from.title}</button>
                          ) : (
                            tr("Недоступная задача")
                          )}{" "}
                          →{" "}
                          {e.to ? (
                            <button onClick={() => onOpen(e.to!.id)}>{e.to.title}</button>
                          ) : (
                            tr("Недоступная задача")
                          )}
                        </p>
                        <p className="gantt-dependency-state">{states[e.state]}</p>
                      </div>
                      {canEdit && e.from && byId.has(e.from.id) && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tr("Удалить FS: {0}", e.from.title)}
                          onClick={() => setLink({ task: byId.get(e.from!.id)!.task, removeId: e.id })}
                        >
                          <Trash2 size={14} />
                        </Button>
                      )}
                    </article>
                  ))
                )}
              </section>
            </>
          )}
        </>
      )}
      {actions && canEdit && (
        <Dialog open onOpenChange={(open) => !open && setActions(null)}>
          <DialogContent container={host} className="gantt-actions-dialog">
            <DialogHeader>
              <DialogTitle>{actions.title}</DialogTitle>
              <DialogDescription>{tr("Действия на плане")}</DialogDescription>
            </DialogHeader>
            <Button
              variant="outline"
              onClick={() => {
                setEditing(actions);
                setActions(null);
              }}
            >
              <CalendarDays size={16} />
              {tr("Изменить даты")}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setLink({ task: actions });
                setActions(null);
              }}
            >
              <Link2 size={16} />
              {tr("Добавить FS-связь")}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {editing && !q.isError && (
        <DateEdit
          key={editing.id}
          task={editing}
          container={host}
          onClose={() => setEditing(null)}
          refresh={refresh}
        />
      )}
      {link && !q.isError && (
        <LinkEdit
          key={link.task.id + ":" + (link.removeId ?? "")}
          task={link.task}
          {...(link.removeId ? { removeId: link.removeId } : {})}
          container={host}
          onClose={() => setLink(null)}
          refresh={refresh}
        />
      )}
    </div>
  );
}
function LinkEdit({
  task,
  removeId,
  container,
  onClose,
  refresh,
}: {
  task: Task;
  removeId?: string;
  container: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  refresh: () => void;
}) {
  const [target, setTarget] = useState(""),
    [error, setError] = useState(""),
    [expectedVersion, setExpectedVersion] = useState(task.version);
  const search = useChoiceSearch();
  const candidates = useTaskChoices(task.projectId, search.term, !removeId);
  const choices =
    candidates.data?.pages.flatMap((page) => page.tasks.filter((item) => item.id !== task.id)) ?? [];
  const q = useQuery({ queryKey: ["task-links", task.id], queryFn: () => client.taskLinks(task.id) });
  const op = useCommand(
    (input: Parameters<typeof client.editTaskLinks>[1]) => client.editTaskLinks(task.id, input),
    () => {
      refresh();
      onClose();
    },
    refresh,
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !op.frozen) onClose();
      }}
    >
      <DialogContent container={container.current} className="planning-dialog">
        <DialogHeader>
          <DialogTitle>{removeId ? tr("Удалить FS-связь") : tr("Новая FS-связь")}</DialogTitle>
          <DialogDescription>
            {task.title}
            <span>
              {removeId
                ? tr("Следующая задача больше не будет зависеть от этой.")
                : tr("Следующую задачу можно начать после завершения этой.")}
            </span>
          </DialogDescription>
        </DialogHeader>
        {q.isError ? (
          <p role="alert">
            {tr("Связи недоступны.")} <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
          </p>
        ) : (
          <form
            className="calendar-dates-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!q.data) return;
              const input = {
                commandId: crypto.randomUUID(),
                expectedVersion,
                payload: removeId
                  ? { action: "remove" as const, linkId: removeId }
                  : { action: "add" as const, kind: "blocks" as const, targetId: target },
              };
              const parsed = LinkCommandSchema.safeParse(input);
              if (!parsed.success) {
                setError(tr("Выберите задачу или укажите её UUID"));
                return;
              }
              setError("");
              op.submit(parsed.data);
            }}
          >
            {!removeId && (
              <>
                <label>
                  {tr("Найти задачу проекта")}
                  <Input
                    placeholder={tr("Название или номер PLK")}
                    maxLength={160}
                    value={search.input}
                    disabled={op.frozen}
                    onChange={(event) => {
                      search.setInput(event.target.value);
                      setTarget("");
                    }}
                  />
                </label>
                <label>
                  {tr("Следующая задача")}
                  <select
                    aria-label={tr("Следующая задача")}
                    disabled={op.frozen || search.settling || !candidates.isSuccess}
                    value={choices.some((t) => t.id === target) ? target : ""}
                    onChange={(event) => setTarget(event.target.value)}
                  >
                    <option value="">
                      {search.settling || candidates.isPending ? tr("Ищем задачи…") : tr("Выберите задачу")}
                    </option>
                    {choices.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.key} · {item.title}
                      </option>
                    ))}
                  </select>
                </label>
                {candidates.isError && (
                  <p role="alert">
                    {tr("Не удалось загрузить задачи.")}{" "}
                    <Button type="button" variant="ghost" onClick={() => void candidates.refetch()}>
                      {tr("Повторить поиск")}
                    </Button>
                  </p>
                )}
                {!search.settling && candidates.isSuccess && !choices.length && !candidates.hasNextPage && (
                  <p role="status">{tr("Подходящих задач в проекте нет.")}</p>
                )}
                {candidates.hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={op.frozen || search.settling || candidates.isFetchingNextPage}
                    onClick={() => void candidates.fetchNextPage()}
                  >
                    {tr("Ещё задачи")}
                  </Button>
                )}
                <details>
                  <summary>{tr("Связать по UUID")}</summary>
                  <label>
                    {tr("UUID доступной задачи")}
                    <Input
                      aria-label={tr("UUID следующей задачи")}
                      value={target}
                      disabled={op.frozen}
                      onChange={(e) => setTarget(e.target.value)}
                    />
                  </label>
                </details>
              </>
            )}
            {q.data && q.data.version !== expectedVersion && (
              <p role="alert">
                {tr("Задача изменена. Проверьте связи и подтвердите текущую версию.")}
                <Button
                  type="button"
                  variant="outline"
                  disabled={op.frozen}
                  onClick={() => setExpectedVersion(q.data!.version)}
                >
                  {tr("Использовать текущую версию")}
                </Button>
              </p>
            )}
            {(error || op.error) && (
              <p role="alert">
                {error || explain(op.error, tr("Связь не сохранена"))}
                {op.frozen && !op.isPending ? tr(" Результат неизвестен, повторите ту же команду.") : ""}
              </p>
            )}
            <Button type="submit" disabled={q.isPending || op.isPending || (!removeId && !target)}>
              {op.frozen ? tr("Повторить команду") : removeId ? tr("Удалить связь") : tr("Создать связь")}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
