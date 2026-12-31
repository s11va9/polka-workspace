import { localDateFormat, tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { taskProgress } from "../../shared/format.js";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, CalendarDays, Flag, Play } from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { CalendarDateSchema, type Task, type Project, type QuerySpec } from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useBoardRefresh } from "../../views/board/management.js";
import { QuerySelect } from "../../views/query/index.js";
import "./calendar.css";
import { day, shift, span } from "./day.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import { DateEdit } from "./date-edit.js";
const shortDate = localDateFormat({ day: "numeric", month: "short", timeZone: "UTC" });
const longDate = localDateFormat({
  day: "numeric",
  month: "long",
  weekday: "long",
  timeZone: "UTC",
});
const monthYear = localDateFormat({ month: "long", year: "numeric", timeZone: "UTC" });
const label = (date: string, full = false) => (full ? longDate : shortDate).format(day(date));
const atZone = (zone: string) => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (name: string) => parts.find((p) => p.type === name)!.value;
  return part("year") + "-" + part("month") + "-" + part("day");
};
type CalendarMode = "day" | "week" | "month";
type CalendarDisplay = "deadlines" | "bounds" | "span";
function readCalendarSettings(key: string): {
  anchor: string;
  zone: string;
  mode: CalendarMode;
  display: CalendarDisplay;
} {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      saved &&
      CalendarDateSchema.safeParse(saved.anchor).success &&
      typeof saved.zone === "string" &&
      ["day", "week", "month"].includes(saved.mode)
    ) {
      atZone(saved.zone);
      return {
        anchor: saved.anchor,
        zone: saved.zone,
        mode: saved.mode,
        display: ["bounds", "span"].includes(saved.display) ? saved.display : "deadlines",
      };
    }
  } catch {
    // When storage is unavailable or its value is obsolete, use this device's calendar.
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return { anchor: atZone(zone), zone, mode: "month", display: "deadlines" };
}
const monday = (d: string) => shift(d, -((day(d).getUTCDay() + 6) % 7));
const phoneMedia = "(max-width: 700px)";
function period(anchor: string, mode: CalendarMode, phone: boolean) {
  if (mode === "day") return { from: anchor, to: anchor };
  if (mode === "week") {
    const from = monday(anchor);
    return { from, to: shift(from, 6) };
  }
  const first = anchor.slice(0, 7) + "-01",
    last = day(first);
  last.setUTCMonth(last.getUTCMonth() + 1);
  last.setUTCDate(0);
  // Only the desktop grid displays the first and last partial weeks.
  if (phone) return { from: first, to: last.toISOString().slice(0, 10) };
  const from = monday(first);
  return { from, to: shift(monday(last.toISOString().slice(0, 10)), 6) };
}
export function CalendarView({
  me,
  project,
  boardId,
  spec,
  onOpen,
  renderToolbar,
}: {
  me: string;
  project: Project;
  boardId: string;
  spec: QuerySpec;
  onOpen: (id: string) => void;
  renderToolbar: (controls: ReactNode) => ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null),
    pointer = useRef<{ task: Task; origin: string; id: number; x: number; y: number; moved: boolean } | null>(
      null,
    ),
    suppressClick = useRef(false),
    refresh = useBoardRefresh();
  const [dropDate, setDropDate] = useState<string | null>(null);
  const settingsKey = `polka.calendar.${me}.${project.id}.${boardId}`;
  const [{ anchor, mode, zone, display }, setSettings] = useState(() => readCalendarSettings(settingsKey));
  useEffect(() => {
    try {
      sessionStorage.setItem(settingsKey, JSON.stringify({ anchor, mode, zone, display }));
    } catch {
      // Navigation still works when browser storage is disabled.
    }
  }, [settingsKey, anchor, mode, zone, display]);
  const setAnchor = (anchor: string) => setSettings((state) => ({ ...state, anchor }));
  const [editing, setEditing] = useState<{ task: Task; offset?: number } | null>(null),
    [zoneError, setZoneError] = useState(false);
  const [phone, setPhone] = useState(() => window.matchMedia(phoneMedia).matches);
  useEffect(() => {
    const media = window.matchMedia(phoneMedia);
    const resize = () => setPhone(media.matches);
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  const { from, to } = period(anchor, mode, phone),
    dates = Array.from({ length: span(from, to) + 1 }, (_, i) => shift(from, i));
  const unscheduled = spec.all.some(
    (item) => item.kind === "date" && item.field === "dueDate" && item.op === "empty",
  );
  const q = useInfiniteQuery({
    queryKey: ["task-query", project.id, boardId, "calendar", from, to, unscheduled ? null : display, spec],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unscheduled
        ? client.queryTasks(project.id, { boardId, spec, ...(pageParam ? { cursor: pageParam } : {}) })
        : client.calendarTasks(project.id, {
            display,
            boardId,
            from: from < "2000-01-01" ? "2000-01-01" : from,
            to: to > "2199-12-31" ? "2199-12-31" : to,
            spec,
            ...(pageParam ? { cursor: pageParam } : {}),
          }),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
    refetchInterval: 15000,
  });
  const tasks = q.data?.pages.flatMap((p) => p.tasks) ?? [],
    today = atZone(zone),
    writable = project.capabilities.includes("edit_fields") && !project.archived;
  const [reveal, setReveal] = useState<{ date: string; focus: boolean } | null>(null);
  const revealOnPhone = (date: string) => {
    if (phone) setReveal({ date, focus: false });
  };
  useEffect(() => {
    if (!reveal || anchor !== reveal.date || !q.isSuccess) return;
    const frame = requestAnimationFrame(() => {
      const cell = host.current?.querySelector<HTMLElement>(`.calendar-day[data-date="${reveal.date}"]`);
      if (cell) {
        if (reveal.focus) cell.focus({ preventScroll: true });
        cell.scrollIntoView({ block: phone ? "start" : "nearest", inline: "nearest" });
      }
      setReveal(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal, anchor, q.isSuccess, phone]);
  const step = (n: number) => {
    if (mode === "month") {
      const v = day(anchor.slice(0, 7) + "-01");
      v.setUTCMonth(v.getUTCMonth() + n);
      const next = v.toISOString().slice(0, 10);
      if (next >= "2000-01-01" && next <= "2199-12-31") {
        setAnchor(next);
        revealOnPhone(next);
      }
    } else {
      const next = shift(anchor, n * (mode === "week" ? 7 : 1));
      if (next >= "2000-01-01" && next <= "2199-12-31") {
        setAnchor(next);
        revealOnPhone(next);
      }
    }
  };
  const focusDate = (date: string) => {
    if (date < "2000-01-01" || date > "2199-12-31") return;
    setAnchor(date);
    setReveal({ date, focus: true });
  };
  const targetDate = (event: PointerEvent) => {
    const el = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>(".calendar-day[data-date]");
    return el && host.current?.contains(el) ? (el.dataset.date ?? null) : null;
  };
  const byDay = new Map(dates.map((date) => [date, [] as Task[]]));
  for (const task of tasks) {
    if (!task.dueDate) continue;
    const start = task.startDate;
    if (display === "span" && start) {
      // Clip long tasks to the visible days before expanding them.
      for (let d = start < from ? from : start; d <= to && d <= task.dueDate; d = shift(d, 1))
        byDay.get(d)?.push(task);
    } else {
      byDay.get(task.dueDate)?.push(task);
      if (display === "bounds" && start && start !== task.dueDate) byDay.get(start)?.push(task);
    }
  }
  const render = (date: string) => {
    const rows = byDay.get(date) ?? [];
    return (
      <section
        key={date}
        className="calendar-day"
        tabIndex={date === anchor ? 0 : -1}
        data-selected={date === anchor}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
          const distance = steps[event.key];
          if (distance === undefined) return;
          event.preventDefault();
          focusDate(shift(date, distance));
        }}
        data-empty={rows.length === 0}
        data-today={date === today}
        data-outside={mode === "month" && !date.startsWith(anchor.slice(0, 7))}
        aria-label={date}
        data-date={date}
        data-drop={date === dropDate}
      >
        <header>
          <time dateTime={date} aria-current={date === today ? "date" : undefined}>
            <span className="calendar-desktop-date">
              {mode === "month" ? Number(date.slice(8)) : label(date, true)}
            </span>
            <span className="calendar-mobile-date">{label(date, true)}</span>
          </time>
          {date === today && <span>{tr("Сегодня")}</span>}
        </header>
        {rows.map((task) => (
          <article
            key={task.id}
            className="calendar-task"
            data-priority={task.priority}
            data-status={task.status}
          >
            <button
              className="calendar-title"
              title={
                display === "bounds"
                  ? (date === task.dueDate ? tr("Срок") : tr("Начало")) + " · " + task.title
                  : task.title
              }
              onClick={() => onOpen(task.id)}
            >
              {display === "bounds" &&
                (date === task.dueDate ? (
                  <Flag size={12} role="img" aria-label={tr("Срок")} />
                ) : (
                  <Play size={12} role="img" aria-label={tr("Начало")} />
                ))}
              {task.title}
            </button>
            {(task.startDate || mode !== "month") && (
              <small>
                {task.startDate ? `${label(task.startDate)} — ${label(task.dueDate!)}` : tr("Весь день")}
              </small>
            )}
            {writable && (
              <Button
                variant="ghost"
                size="icon-sm"
                onPointerDown={(e) => {
                  if (e.button !== 0 || !e.isPrimary) return;
                  suppressClick.current = false;
                  e.preventDefault();
                  pointer.current = {
                    task,
                    origin: date,
                    id: e.pointerId,
                    x: e.clientX,
                    y: e.clientY,
                    moved: false,
                  };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  const p = pointer.current;
                  if (!p || p.id !== e.pointerId) return;
                  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) p.moved = true;
                  if (p.moved) setDropDate(targetDate(e));
                }}
                onPointerUp={(e) => {
                  const p = pointer.current;
                  if (!p || p.id !== e.pointerId) return;
                  pointer.current = null;
                  setDropDate(null);
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  if (!p.moved) return;
                  e.preventDefault();
                  suppressClick.current = true;
                  const target = targetDate(e);
                  if (target && target !== p.origin)
                    setEditing({ task: p.task, offset: span(p.origin, target) });
                }}
                onPointerCancel={() => {
                  pointer.current = null;
                  suppressClick.current = false;
                  setDropDate(null);
                }}
                aria-description={tr("Нажмите, чтобы изменить даты, или перетащите на нужный день")}
                aria-label={tr("Изменить даты: {0}", task.title)}
                onClick={(event) => {
                  if (suppressClick.current && event.detail !== 0) {
                    suppressClick.current = false;
                    return;
                  }
                  setEditing({ task });
                }}
              >
                <CalendarDays size={13} />
              </Button>
            )}
          </article>
        ))}
        {mode === "month" && rows.length > 2 && (
          <button
            type="button"
            className="calendar-more"
            aria-label={tr("Ещё {0} · открыть {1}", rows.length - 2, label(date, true))}
            onClick={() => {
              setSettings((state) => ({ ...state, anchor: date, mode: "day" }));
              setReveal({ date, focus: true });
            }}
          >
            {tr("Ещё")} {rows.length - 2}
          </button>
        )}
        {!rows.length && (mode !== "month" || date === anchor) && q.isSuccess && !q.hasNextPage && (
          <p className={mode === "month" ? "calendar-muted calendar-selected-empty" : "calendar-muted"}>
            {display === "deadlines" ? tr("Нет задач со сроком на этот день") : tr("На этот день нет задач")}
          </p>
        )}
      </section>
    );
  };
  return (
    <div ref={host} className="calendar-workspace" aria-label={tr("Календарь задач")}>
      {renderToolbar(
        unscheduled ? null : (
          <>
            <div className="query-field calendar-anchor">
              <TaskDateField
                label={tr("Дата календаря")}
                calendarButtonLabel={tr("Выбрать дату календаря")}
                value={anchor}
                onChange={(value) => value && setAnchor(value)}
                onDateCommit={revealOnPhone}
              />
            </div>
            <label className="query-field">
              <span>{tr("Показывать")}</span>
              <QuerySelect
                aria-label={tr("Отображение задач в календаре")}
                value={display}
                onChange={(e) => {
                  const selected = e.target.value as CalendarDisplay;
                  setSettings((state) => ({ ...state, display: selected }));
                }}
              >
                <option value="deadlines">{tr("Только сроки")}</option>
                <option value="bounds">{tr("Начало и срок")}</option>
                <option value="span">{tr("Весь период")}</option>
              </QuerySelect>
            </label>
            <label className="query-field">
              <span>{tr("Часовой пояс")}</span>
              <QuerySelect
                aria-label={tr("Часовой пояс календаря")}
                value={zone}
                onChange={(e) => {
                  try {
                    atZone(e.target.value);
                    const selected = e.target.value;
                    setSettings((state) => ({ ...state, zone: selected }));
                    setZoneError(false);
                  } catch {
                    setZoneError(true);
                  }
                }}
              >
                {[
                  ...new Set([
                    zone,
                    "UTC",
                    "Asia/Bangkok",
                    "Europe/Moscow",
                    "Europe/Berlin",
                    "America/New_York",
                    "Pacific/Kiritimati",
                    "Pacific/Honolulu",
                  ]),
                ].map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </QuerySelect>
            </label>
            <div className="query-field calendar-mode-field">
              <span>{tr("Период")}</span>
              <div
                className="calendar-actions calendar-settings-buttons"
                role="group"
                aria-label={tr("Масштаб календаря")}
              >
                {(["day", "week", "month"] as const).map((id, i) => (
                  <Button
                    key={id}
                    variant={mode === id ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={mode === id}
                    onClick={() => setSettings((state) => ({ ...state, mode: id }))}
                  >
                    {[tr("День"), tr("Неделя"), tr("Месяц")][i]}
                  </Button>
                ))}
              </div>{" "}
            </div>
            <div
              className="calendar-settings-buttons calendar-step"
              role="group"
              aria-label={tr("Навигация календаря")}
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("Предыдущий период")}
                onClick={() => step(-1)}
              >
                <ChevronLeft size={17} />
              </Button>
              <Button variant="outline" size="sm" onClick={() => focusDate(today)}>
                {tr("Сегодня")}
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("Следующий период")}
                onClick={() => step(1)}
              >
                <ChevronRight size={17} />
              </Button>
            </div>
          </>
        ),
      )}
      <div className="calendar-range-summary">
        <h3>
          {unscheduled
            ? tr("Задачи без срока")
            : mode === "month"
              ? monthYear.format(day(anchor))
              : mode === "week"
                ? `${label(from)} — ${label(to)}`
                : label(anchor, true)}
        </h3>
        <span className="calendar-muted">{taskProgress(tasks.length, q.data?.pages[0]?.total)}</span>
      </div>
      {zoneError && <p role="alert">{tr("Неизвестный часовой пояс")}</p>}
      {q.isPending && <p role="status">{tr("Загружаем календарь…")}</p>}
      {q.isError && (
        <p role="alert">
          {explain(q.error, tr("Календарь недоступен"))}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Обновить календарь")}
          </Button>
        </p>
      )}
      {q.isSuccess && unscheduled && (
        <div className="calendar-unscheduled">
          {tasks.map((task) => (
            <article key={task.id}>
              <button type="button" className="calendar-title" onClick={() => onOpen(task.id)}>
                {task.title}
              </button>
              {writable && (
                <Button variant="outline" size="sm" onClick={() => setEditing({ task })}>
                  {tr("Назначить срок")}
                </Button>
              )}
            </article>
          ))}
        </div>
      )}
      {!q.isError && !unscheduled && (
        <div
          className={`calendar-grid calendar-${mode}`}
          style={
            mode === "month" && !phone
              ? { gridTemplateRows: `32px repeat(${dates.length / 7}, minmax(110px, 1fr))` }
              : undefined
          }
        >
          <div className="calendar-weekdays">
            {[tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
          {dates.map(render)}
        </div>
      )}
      {q.isSuccess && !tasks.length && (
        <p className="calendar-muted">
          {unscheduled
            ? tr("У всех найденных задач есть срок.")
            : display === "deadlines"
              ? tr("На этот период нет сроков задач.")
              : tr("Нет задач с датами в выбранном интервале.")}
        </p>
      )}
      {q.hasNextPage && (
        <Button variant="outline" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {q.isFetchingNextPage ? tr("Загрузка…") : tr("Показаны не все задачи. Загрузить ещё")}
        </Button>
      )}
      {editing && !q.isError && (
        <DateEdit
          key={editing.task.id + ":" + (editing.offset ?? 0)}
          task={editing.task}
          offset={editing.offset ?? 0}
          container={host}
          onClose={() => setEditing(null)}
          refresh={refresh}
        />
      )}
    </div>
  );
}
