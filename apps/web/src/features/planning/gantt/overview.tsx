import { formatDay, currentLanguage, localDateFormat, tr } from "@polka/ui/locale";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Diamond } from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import type { QuerySpec, ScheduleOverview } from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import { day, shift, span } from "../dates/day.js";

type Scheduled = ScheduleOverview["items"][number];
const shortDate = localDateFormat({ day: "numeric", month: "short", timeZone: "UTC" });
const longDate = localDateFormat({
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const monthName = localDateFormat({ month: "short", timeZone: "UTC" });
const weekday = localDateFormat({ weekday: "short", timeZone: "UTC" });
const monday = (iso: string) => shift(iso, -((day(iso).getUTCDay() + 6) % 7));
const byDate = (a: Scheduled, b: Scheduled) =>
  a.end.localeCompare(b.end) || a.title.localeCompare(b.title, currentLanguage()) || a.id.localeCompare(b.id);

export function ScheduleOverviewPanel({
  projectId,
  spec,
  mode,
  anchor,
  viewSwitch,
  onOpen,
  onDrill,
}: {
  projectId: string;
  spec: QuerySpec;
  mode: "project" | "week";
  anchor: string;
  viewSwitch: ReactNode;
  onOpen: (id: string) => void;
  onDrill: (task: Scheduled) => void;
}) {
  const [week, setWeek] = useState(() => monday(anchor));
  const overview = useQuery({
    queryKey: ["task-query", projectId, "schedule-overview", spec, mode, mode === "week" ? week : null],
    queryFn: async ({ signal }) => {
      const input = { spec, ...(mode === "week" ? { week } : {}) };
      const first = await client.scheduleOverview(projectId, input);
      const items = new Map(first.items.map((item) => [item.id, item]));
      let after = first.next;
      while (after) {
        signal.throwIfAborted();
        const page = await client.scheduleOverview(projectId, { ...input, after });
        for (const item of page.items) items.set(item.id, item);
        after = page.next;
      }
      return { ...first, items: [...items.values()].sort(byDate) };
    },
  });
  const data = overview.isSuccess ? overview.data : undefined;
  return (
    <section
      className="schedule-overview"
      aria-label={mode === "week" ? tr("Недельный обзор по исполнителям") : tr("Обзор всего проекта")}
    >
      <div className="gantt-toolbar">
        {viewSwitch}
        {mode === "week" ? (
          <div className="gantt-period" role="group" aria-label={tr("Период нагрузки")}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("Предыдущая неделя нагрузки")}
              disabled={week <= "2000-01-03"}
              onClick={() => setWeek(shift(week, -7))}
            >
              <ChevronLeft size={17} />
            </Button>
            <TaskDateField
              label={tr("Неделя нагрузки")}
              value={week}
              onChange={(v) => v && setWeek(monday(v))}
            />
            <time dateTime={shift(week, 6)}>— {formatDay(shift(week, 6))}</time>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("Следующая неделя нагрузки")}
              disabled={shift(week, 7) > "2199-12-31"}
              onClick={() => setWeek(shift(week, 7))}
            >
              <ChevronRight size={17} />
            </Button>
          </div>
        ) : data?.first && data.last ? (
          <p className="schedule-caption">
            <strong>
              {longDate.format(day(data.first))} — {longDate.format(day(data.last))}
            </strong>
            <span>{tr("Все доски проекта")}</span>
          </p>
        ) : null}
        {mode === "week" && data && (
          <div className="schedule-caption">
            <span>{tr("Все доски проекта")}</span>
            <strong className="schedule-week-summary">
              {tr("Уникальных задач:")} {data.items.length} {tr("· Совместных:")}{" "}
              {data.items.filter((task) => task.assignees.length > 1).length}
            </strong>
          </div>
        )}
      </div>
      {overview.isPending ? (
        <p role="status">{tr("Загружаем расписание проекта…")}</p>
      ) : overview.isError ? (
        <p role="alert">
          {explain(overview.error, tr("Расписание недоступно"))}{" "}
          <Button variant="outline" onClick={() => void overview.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      ) : mode === "project" ? (
        <Milestones data={overview.data} onDrill={onDrill} />
      ) : (
        <WeeklyWork
          key={week}
          projectId={projectId}
          week={week}
          items={overview.data.items}
          onOpen={onOpen}
        />
      )}
    </section>
  );
}

function Milestones({ data, onDrill }: { data: ScheduleOverview; onDrill: (task: Scheduled) => void }) {
  if (!data.first || !data.last) return <p>{tr("Нет задач с датами в выбранных условиях.")}</p>;
  const first = data.first.slice(0, 7) + "-01";
  const end = day(data.last);
  const afterLast = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 1))
    .toISOString()
    .slice(0, 10);
  const days = span(first, afterLast);
  const count =
    (day(afterLast).getUTCFullYear() - day(first).getUTCFullYear()) * 12 +
    day(afterLast).getUTCMonth() -
    day(first).getUTCMonth();
  const ticks: { iso: string; left: number; label: string }[] = [];
  const step = Math.max(1, Math.ceil(count / 12));
  for (let offset = 0; offset < count; offset += step) {
    const date = day(first);
    date.setUTCMonth(date.getUTCMonth() + offset);
    const iso = date.toISOString().slice(0, 10);
    ticks.push({
      iso,
      left: (100 * span(first, iso)) / days,
      label: step >= 12 ? String(date.getUTCFullYear()) : monthName.format(date).replace(".", ""),
    });
  }
  return (
    <>
      {!data.items.length ? (
        <p>{tr("В этом периоде нет вех.")}</p>
      ) : (
        <div className="milestone-map">
          <div className="milestone-axis">
            <strong>
              {tr("Вехи ·")} {data.items.length}
            </strong>
            <div>
              {ticks.map((t) => (
                <span key={t.iso} title={t.iso} style={{ left: t.left + "%" }}>
                  {t.label}
                </span>
              ))}
            </div>
          </div>
          {data.items.map((task) => (
            <button
              type="button"
              className="milestone-line"
              key={task.id}
              aria-label={tr("Показать период вехи: {0}", task.title)}
              onClick={() => onDrill(task)}
            >
              <span className="milestone-name">
                {task.title}
                <small>
                  {shortDate.format(day(task.end))} · {task.key}
                </small>
              </span>
              <span className="milestone-track" aria-hidden="true">
                {ticks.map((t) => (
                  <i key={t.iso} style={{ left: t.left + "%" }} />
                ))}
                <Diamond
                  size={15}
                  style={{
                    left: `clamp(8px, ${(100 * (span(first, task.end) + 0.5)) / days}%, calc(100% - 8px))`,
                  }}
                />
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

type WeekRow = { id: string; name: string; tasks: Scheduled[]; days: Scheduled[][] };
function WeeklyWork({
  projectId,
  week,
  items,
  onOpen,
}: {
  projectId: string;
  week: string;
  items: Scheduled[];
  onOpen: (id: string) => void;
}) {
  const members = useQuery({ queryKey: ["members", projectId], queryFn: () => client.members(projectId) });
  const [choice, setChoice] = useState<{ person: string; index: number | null } | null>(null);
  const dates = Array.from({ length: 7 }, (_, i) => shift(week, i));
  const people = new Map<string, WeekRow>();
  const rowFor = (id: string, name: string) => {
    const existing = people.get(id);
    if (existing) return existing;
    const row = { id, name, tasks: [] as Scheduled[], days: dates.map(() => [] as Scheduled[]) };
    people.set(id, row);
    return row;
  };
  for (const member of members.data ?? [])
    if (member.active && member.role !== "guest") rowFor(member.userId, member.name);
  for (const task of items) {
    const assignees = task.assignees.length
      ? task.assignees
      : [{ id: "unassigned", name: tr("Без исполнителя") }];
    for (const person of assignees) {
      const row = rowFor(person.id, person.name);
      row.tasks.push(task);
      dates.forEach((date, i) => {
        if (task.start <= date && date <= task.end) row.days[i]!.push(task);
      });
    }
  }
  const rows = [...people.values()].sort((a, b) =>
    a.id === "unassigned" ? 1 : b.id === "unassigned" ? -1 : a.name.localeCompare(b.name, currentLanguage()),
  );
  const current = choice ? people.get(choice.person) : undefined;
  return (
    <>
      {rows.length > 0 && (
        <div className="week-matrix-scroll" tabIndex={0} aria-label={tr("Недельное расписание")}>
          <table className="week-matrix">
            <thead>
              <tr>
                <th>{tr("Исполнитель")}</th>
                {dates.map((v) => (
                  <th key={v}>
                    {weekday.format(day(v))}
                    <small>{shortDate.format(day(v))}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    <button
                      className="week-person"
                      type="button"
                      disabled={!row.tasks.length}
                      aria-label={tr("Задачи за неделю: {0}", row.name)}
                      aria-pressed={choice?.person === row.id && choice.index === null}
                      onClick={() => setChoice({ person: row.id, index: null })}
                    >
                      {row.name}
                    </button>
                  </th>
                  {row.days.map((tasks, i) => (
                    <td key={i}>
                      {tasks.length ? (
                        <button
                          type="button"
                          className="week-cell"
                          data-overlap={tasks.length > 1}
                          aria-label={tr("{0}, {1}, задач: {2}", row.name, dates[i], tasks.length)}
                          aria-pressed={choice?.person === row.id && choice.index === i}
                          onClick={() => setChoice({ person: row.id, index: i })}
                        >
                          {tasks.length}
                        </button>
                      ) : (
                        <span className="week-empty">—</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!items.length && <p>{tr("На эту неделю задачи с датами не запланированы.")}</p>}
      {items.length > 0 && (
        <p className="schedule-hint">
          {tr("Выберите исполнителя, чтобы увидеть его неделю, или число, чтобы открыть задачи на день.")}
        </p>
      )}
      {current && choice && (
        <div className="week-drill" aria-live="polite">
          <h3>
            {current.name} ·{" "}
            {choice.index === null
              ? `${shortDate.format(day(week))} — ${longDate.format(day(dates[6]!))}`
              : longDate.format(day(dates[choice.index]!))}
          </h3>
          {(choice.index === null ? current.tasks : current.days[choice.index]!).map((t) => (
            <Button variant="ghost" key={t.id} onClick={() => onOpen(t.id)}>
              {t.key} · {t.title}{" "}
              <small>
                {shortDate.format(day(t.start))}
                {t.end !== t.start ? ` — ${shortDate.format(day(t.end))}` : ""}
              </small>
            </Button>
          ))}
        </div>
      )}
    </>
  );
}
