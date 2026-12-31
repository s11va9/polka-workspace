import { formatDay, tr } from "@polka/ui/locale";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, useRef, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import {
  SetEstimateSchema,
  TimeReportQuerySchema,
  type Estimate,
  type TaskCard,
  type TimeReportQuery,
  type SetEstimate,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import { DurationFields, durationParts, durationValue, formatTimeInstant } from "../duration.js";
import { formatCount, formatSeconds } from "../../shared/format.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import { ArrowUpRight, UserRound, Filter, SlidersHorizontal, ChevronDown } from "lucide-react";
import { PersonAvatar, PersonLink } from "../../identity/person-link.js";
import { shortDuration, sharePercent, reportPeriods } from "./report-values.js";
import "./estimates.css";
export { formatSeconds } from "../../shared/format.js";
export function TaskEstimate({ card, canEdit }: { card: TaskCard; canEdit: boolean }) {
  const host = useRef<HTMLDivElement>(null),
    cache = useQueryClient(),
    [editing, setEditing] = useState<Estimate | null>(null);
  const q = useQuery({ queryKey: ["time-estimate", card.id], queryFn: () => client.estimate(card.id) }),
    fact = useQuery({
      queryKey: ["time-entries", card.id, undefined],
      queryFn: () => client.taskTime(card.id),
    });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["time-estimate", card.id] });
    void cache.invalidateQueries({ queryKey: ["task-query", card.projectId] });
    void cache.invalidateQueries({ queryKey: ["time-report"] });
  };
  return (
    <section className="task-estimate" aria-label={tr("Оценка задачи")} ref={host}>
      <header>
        <h3>{tr("План и факт")}</h3>
        <Button
          variant="ghost"
          size="sm"
          disabled={!canEdit || !q.data || q.isError}
          onClick={() => setEditing(q.data!)}
        >
          {tr("Изменить оценку")}
        </Button>
      </header>
      {q.isPending ? (
        <p role="status">{tr("Загружаем оценку…")}</p>
      ) : q.isError ? (
        <p role="alert">
          {explain(q.error, tr("Не удалось загрузить данные времени"))}{" "}
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      ) : (
        <div className="estimate-summary">
          <span>
            {tr("Оценка")}{" "}
            <strong>
              {q.data.estimateSeconds === null ? tr("Не указана") : formatSeconds(q.data.estimateSeconds)}
            </strong>
          </span>
          <span>
            {tr("Факт за всё время")}{" "}
            <strong>
              {fact.isError
                ? tr("Ошибка загрузки")
                : fact.data
                  ? formatSeconds(fact.data.totalSeconds)
                  : tr("Загрузка…")}
            </strong>
          </span>
          {q.data.estimateSeconds !== null && fact.data && !fact.isError && (
            <span>
              {tr("Остаток оценки")}{" "}
              <strong>
                {formatSeconds(BigInt(q.data.estimateSeconds) - BigInt(fact.data.totalSeconds))}
              </strong>
            </span>
          )}
        </div>
      )}
      {editing && (
        <EstimateEdit
          initial={editing}
          canEdit={canEdit}
          current={q.isError ? undefined : q.data}
          host={host}
          onClose={() => setEditing(null)}
          refresh={refresh}
        />
      )}
    </section>
  );
}
function EstimateEdit({
  initial,
  current,
  host,
  onClose,
  refresh,
  canEdit,
}: {
  initial: Estimate;
  current: Estimate | undefined;
  host: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  refresh: () => void;
  canEdit: boolean;
}) {
  const [duration, setDuration] = useState(() => durationParts(initial.estimateSeconds)),
    [version, setVersion] = useState(initial.version),
    [invalid, setInvalid] = useState("");
  const op = useCommand(
    (input: SetEstimate) => client.setEstimate(initial.taskId, input),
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
      <DialogContent container={host.current}>
        <DialogHeader>
          <DialogTitle>{tr("Оценка трудозатрат")}</DialogTitle>
          <DialogDescription>{tr("Сколько рабочего времени потребуется на всю задачу?")}</DialogDescription>
        </DialogHeader>
        <form
          className="estimate-form"
          onSubmit={(e) => {
            e.preventDefault();
            const value = SetEstimateSchema.safeParse({
              commandId: crypto.randomUUID(),
              expectedVersion: version,
              payload: { estimateSeconds: durationValue(duration) },
            });
            if (!value.success) {
              setInvalid(tr("Укажите оценку до 8760 часов. Минуты и секунды — от 0 до 59."));
              return;
            }
            setInvalid("");
            op.submit(value.data);
          }}
        >
          <DurationFields
            label={tr("Плановое время")}
            value={duration}
            onChange={setDuration}
            disabled={op.frozen}
          />
          <div className="estimate-clear">
            <span>
              {durationValue(duration) === null ? tr("Оценка не указана") : tr("Нулевая оценка допустима")}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={op.frozen || durationValue(duration) === null}
              onClick={() => setDuration(durationParts(null))}
            >
              {tr("Убрать оценку")}
            </Button>
          </div>
          {invalid && <p role="alert">{invalid}</p>}
          {op.error && <p role="alert">{explain(op.error, tr("Не удалось сохранить оценку"))}</p>}
          {current && current.version !== version && (
            <div className="estimate-conflict">
              <p>
                {tr("Текущая версия")} {current.version}:{" "}
                {current.estimateSeconds === null ? tr("без оценки") : formatSeconds(current.estimateSeconds)}
                {tr(". Введённая оценка сохранена.")}
              </p>
              <Button
                type="button"
                variant="outline"
                disabled={op.frozen}
                onClick={() => setVersion(current.version)}
              >
                {tr("Использовать текущую версию")}
              </Button>
            </div>
          )}
          <Button type="submit" disabled={!canEdit || op.isPending}>
            {op.isPending
              ? tr("Сохраняем…")
              : op.frozen
                ? tr("Повторить сохранение")
                : tr("Сохранить оценку")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export function ProjectTimeReport({
  projectId,
  me,
  onOpenTask,
}: {
  projectId: string;
  me: string;
  onOpenTask: (id: string) => void;
}) {
  const [initial] = useState(() => {
    const d = today();
    return {
      fromDate: d.slice(0, 8) + "01",
      toDate: d,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    };
  });
  const navigate = useNavigate();
  const search = useRouterState({ select: (state) => state.location.search });
  const applied = useMemo<TimeReportQuery>(
    () => ({
      fromDate: search.from ?? initial.fromDate,
      toDate: search.to ?? initial.toDate,
      timezone: search.zone ?? initial.timezone,
      ...(search.author ? { authorId: search.author } : {}),
      rows: search.rows ?? "actual",
    }),
    [initial, search.from, search.to, search.zone, search.author, search.rows],
  );
  const showReport = (next: TimeReportQuery) =>
    void navigate({
      to: "/",
      search: ({ from: _from, to: _to, zone: _zone, author: _author, rows: _rows, ...context }) => ({
        ...context,
        project: projectId,
        view: "time",
        from: next.fromDate,
        to: next.toDate,
        zone: next.timezone,
        ...(next.authorId ? { author: next.authorId } : {}),
        rows: next.rows ?? "actual",
      }),
    });
  const [draft, setDraft] = useState({
      fromDate: applied.fromDate,
      toDate: applied.toDate,
      timezone: applied.timezone,
      authorId: applied.authorId ?? "",
    }),
    [fromValid, setFromValid] = useState(true),
    [toValid, setToValid] = useState(true),
    [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    setDraft({
      fromDate: applied.fromDate,
      toDate: applied.toDate,
      timezone: applied.timezone,
      authorId: applied.authorId ?? "",
    });
    setSubmitted(false);
    setFromValid(true);
    setToValid(true);
  }, [applied.fromDate, applied.toDate, applied.timezone, applied.authorId]);
  const candidate = TimeReportQuerySchema.safeParse({ ...draft, authorId: draft.authorId || undefined });
  const changed =
    !fromValid ||
    !toValid ||
    draft.fromDate !== applied.fromDate ||
    draft.toDate !== applied.toDate ||
    draft.timezone !== applied.timezone ||
    draft.authorId !== (applied.authorId ?? "");
  const invalid = !fromValid || !toValid || !candidate.success;
  const periods = reportPeriods(draft.timezone);
  const preset = periods.find((p) => p.fromDate === draft.fromDate && p.toDate === draft.toDate);
  const applyPeriod = (fromDate: string, toDate: string) => {
    const next = { ...draft, fromDate, toDate };
    setDraft(next);
    setFromValid(true);
    setToValid(true);
    const parsed = TimeReportQuerySchema.safeParse({ ...next, authorId: next.authorId || undefined });
    setSubmitted(!parsed.success);
    if (parsed.success) {
      showReport({ ...parsed.data, rows: applied.rows ?? "actual" });
      setExpanded(false);
    }
  };
  const filterAuthor = (authorId: string) => {
    const next = { ...applied, authorId: authorId === applied.authorId ? undefined : authorId };
    showReport(next);
  };
  const periodLabel = formatDay;
  type Pages = NonNullable<TimeReportQuery["pages"]>;
  const filterKey = JSON.stringify([projectId, me, applied]);
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<{ filterKey: string; pages: Pages }>({ filterKey, pages: {} });
  const pages = detail.filterKey === filterKey ? detail.pages : {};
  const q = useQuery({
      queryKey: ["time-report", projectId, filterKey, pages],
      queryFn: () => client.timeReport(projectId, { ...applied, pages }),
      placeholderData: (previous, previousQuery) =>
        previousQuery?.queryKey[2] === filterKey ? previous : undefined,
    }),
    data = q.isError ? undefined : q.data;
  const pager = (section: keyof Pages, total: number, label: string) => {
    const current = data?.query.pages?.[section] ?? 1;
    if (total <= 100 && current === 1) return null;
    const last = Math.max(1, Math.ceil(total / 100));
    const select = (page: number) => setDetail({ filterKey, pages: { ...pages, [section]: page } });
    return (
      <nav className="report-pages" aria-label={label} aria-busy={q.isFetching}>
        <Button
          size="sm"
          variant="outline"
          disabled={q.isFetching || current === 1}
          onClick={() => select(Math.min(current - 1, last))}
        >
          {tr("Назад")}
        </Button>
        <span aria-live="polite">
          {current > last ? tr("Данные изменились") : tr("{0} из {1}", current, last)}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={q.isFetching || current >= last}
          onClick={() => select(current + 1)}
        >
          {tr("Далее")}
        </Button>
      </nav>
    );
  };
  return (
    <section className="project-time" aria-label={tr("Отчёт времени")}>
      <div className="report-shortcuts">
        <div className="report-presets" role="group" aria-label={tr("Быстрый выбор периода")}>
          {periods.map((p) => (
            <Button
              key={p.label}
              variant="ghost"
              size="sm"
              aria-pressed={preset === p && fromValid && toValid}
              onClick={() => applyPeriod(p.fromDate, p.toDate)}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <Button
          className="report-toggle"
          variant="outline"
          type="button"
          aria-expanded={expanded}
          aria-controls="report-filters"
          onClick={() => setExpanded(!expanded)}
        >
          <SlidersHorizontal size={15} /> {tr("Период и автор")} <ChevronDown size={14} />
        </Button>
        <Button
          className="report-mine"
          variant={applied.authorId === me ? "secondary" : "outline"}
          size="sm"
          aria-pressed={applied.authorId === me}
          disabled={changed}
          onClick={() => filterAuthor(me)}
        >
          <UserRound size={15} />
          {tr("Моё время")}
        </Button>
      </div>
      <form
        id="report-filters"
        className="report-filters"
        data-expanded={expanded || undefined}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(true);
          if (!invalid && candidate.success) {
            showReport({ ...candidate.data, rows: applied.rows ?? "actual" });
            setExpanded(false);
            setSubmitted(false);
          }
        }}
      >
        <TaskDateField
          label={tr("Начало периода")}
          calendarButtonLabel={tr("Календарь начала")}
          value={draft.fromDate || null}
          onChange={(v) => setDraft({ ...draft, fromDate: v ?? "" })}
          onValidityChange={setFromValid}
        />
        <TaskDateField
          label={tr("Конец периода")}
          value={draft.toDate || null}
          onChange={(v) => setDraft({ ...draft, toDate: v ?? "" })}
          onValidityChange={setToValid}
        />
        <label>
          {tr("Часовой пояс")}
          <Input
            aria-label={tr("Часовой пояс отчёта")}
            required
            list="report-zones"
            value={draft.timezone}
            onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
          />
          <datalist id="report-zones">
            {[
              ...new Set([
                initial.timezone,
                "UTC",
                "Europe/Moscow",
                "Asia/Bangkok",
                "America/New_York",
                "Europe/Berlin",
                "Pacific/Apia",
              ]),
            ].map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        </label>
        <label>
          {tr("Автор")}
          <select
            aria-label={tr("Автор отчёта")}
            value={draft.authorId}
            onChange={(e) => setDraft({ ...draft, authorId: e.target.value })}
          >
            <option value="">{tr("Все авторы")}</option>
            <option value={me}>{tr("Только я")}</option>
            {applied.authorId &&
              applied.authorId !== me &&
              !data?.authorChoices.some((a) => a.id === applied.authorId) && (
                <option value={applied.authorId}>{tr("Выбранный автор")}</option>
              )}
            {data?.authorChoices
              .filter((a) => a.id !== me)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        <Button type="submit">{tr("Показать")}</Button>
      </form>
      {invalid && submitted && (
        <p className="report-invalid" role="alert">
          {tr(
            "Проверьте даты и часовой пояс. Конец периода должен быть не раньше начала, а длительность — до 366 дней.",
          )}
        </p>
      )}
      {q.isPending && <p role="status">{tr("Готовим отчёт…")}</p>}
      {q.isError && (
        <p role="alert">
          {explain(q.error, tr("Не удалось загрузить данные времени"))}{" "}
          <Button variant="outline" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {data && (
        <>
          <p className={changed ? "report-window" : "report-applied"} role="status">
            {changed ? tr("Показан предыдущий отчёт") : tr("Период отчёта")} ·{" "}
            {periodLabel(data.query.fromDate)} — {periodLabel(data.query.toDate)} · {data.query.timezone}
            {applied.authorId && applied.authorId !== me && (
              <>
                {" "}
                ·{" "}
                {data.authorChoices.find((a) => a.id === applied.authorId)?.name ??
                  data.authors.find((a) => a.id === applied.authorId)?.name ??
                  tr("Выбранный автор")}
              </>
            )}
          </p>
          <div className="report-summary">
            <div className="report-fact">
              <span>{tr("Учтено за период")}</span>
              <strong data-testid="period-actual" title={formatSeconds(data.actualSeconds)}>
                {shortDuration(data.actualSeconds)}
              </strong>
              <small>
                {formatCount(data.entryCount, "record")} · {formatCount(data.authorCount, "member")}
              </small>
            </div>
            <div>
              <span>{tr("Оценка всего проекта")}</span>
              <strong title={formatSeconds(data.projectEstimateSeconds)}>
                {shortDuration(data.projectEstimateSeconds)}
              </strong>
              <small>
                {formatCount(data.projectTaskCount - data.missingEstimateCount, "task")}{" "}
                {tr("с оценкой, включая архив")}
              </small>
            </div>
            <button
              type="button"
              className="report-missing"
              disabled={changed}
              aria-pressed={applied.rows === "missing"}
              aria-label={tr("Задачи без оценки")}
              title={tr("Показать задачи без оценки")}
              onClick={() =>
                showReport({ ...applied, rows: applied.rows === "missing" ? "actual" : "missing" })
              }
            >
              <span>
                {tr("Без оценки")} <ArrowUpRight size={15} />
              </span>
              <strong>
                {data.missingEstimateCount}{" "}
                <small>
                  {tr("из")} {data.projectTaskCount}
                </small>
              </strong>
              <small>
                {data.missingEstimateCount ? tr("Показать задачи") : tr("Все доступные задачи оценены")}
              </small>
            </button>
          </div>
          {data.emptyCivilInterval && (
            <p role="status">{tr("В выбранном часовом поясе этот день пропущен. За него нет записей.")}</p>
          )}
          {data.entryCount === 0 && (
            <p className="report-empty">
              {tr("За период нет записей времени. Запустите таймер или добавьте время в карточке задачи.")}
            </p>
          )}
          {data.truncated && (
            <p role="status">
              {tr("По 100 строк на странице. Итоги включают все доступные записи за период.")}
            </p>
          )}
          <div className="report-groups">
            <section>
              <div className="report-group-header">
                <h3>
                  {tr("По задачам")} <small>{data.taskCount}</small>
                </h3>
                <div className="report-row-modes" role="group" aria-label={tr("Строки отчёта")}>
                  {(
                    [
                      ["actual", tr("С фактом")],
                      ["all", tr("Все оценки и факт")],
                      ["missing", tr("Без оценки")],
                    ] as const
                  ).map(([id, label]) => (
                    <Button
                      key={id}
                      size="sm"
                      variant={applied.rows === id ? "secondary" : "ghost"}
                      aria-pressed={applied.rows === id}
                      disabled={changed}
                      onClick={() => showReport({ ...applied, rows: id })}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>
              {pager("tasks", data.taskCount, tr("Страницы задач"))}
              {!data.taskCount ? (
                <p className="report-empty">
                  {applied.rows === "missing"
                    ? tr("Все доступные задачи оценены.")
                    : applied.rows === "actual"
                      ? tr("Нет задач с записями за этот период.")
                      : tr("Нет задач с оценкой или записями.")}
                </p>
              ) : (
                <div className="report-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>{tr("Задача")}</th>
                        <th>{tr("Факт периода")}</th>
                        <th>{tr("Оценка")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.tasks.map((row) => (
                        <tr key={row.task.id}>
                          <td>
                            <Button variant="ghost" onClick={() => onOpenTask(row.task.id)}>
                              <span>{row.task.key}</span>
                              {row.task.title}
                            </Button>
                          </td>
                          <td title={formatSeconds(row.actualSeconds)}>{shortDuration(row.actualSeconds)}</td>
                          <td>
                            {row.estimateSeconds === null ? (
                              <span className="report-not-set">{tr("Нет")}</span>
                            ) : (
                              <span title={formatSeconds(row.estimateSeconds)}>
                                {shortDuration(row.estimateSeconds)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section>
              <div className="report-group-header">
                <h3>
                  {tr("По авторам")} <small>{data.authorCount}</small>
                </h3>
              </div>
              {pager("authors", data.authorCount, tr("Страницы авторов"))}
              {data.authorCount === 0 && <p className="report-empty">{tr("За этот период нет записей.")}</p>}
              {data.authors.map((a) => (
                <div className="report-author" key={a.id}>
                  <PersonLink id={a.id} name={a.name}>
                    <PersonAvatar name={a.name} />
                    <span>{a.name}</span>
                  </PersonLink>
                  <span className="report-duration" title={formatSeconds(a.actualSeconds)}>
                    {shortDuration(a.actualSeconds)}
                  </span>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label={
                      applied.authorId === a.id ? tr("Показать всех авторов") : tr("Только записи: ") + a.name
                    }
                    title={
                      applied.authorId === a.id ? tr("Показать всех авторов") : tr("Показать записи автора")
                    }
                    aria-pressed={applied.authorId === a.id}
                    onClick={() => filterAuthor(a.id)}
                    disabled={changed}
                  >
                    <Filter size={14} />
                  </Button>
                  <div className="report-share" aria-hidden="true">
                    <div style={{ width: sharePercent(a.actualSeconds, data.actualSeconds) + "%" }} />
                  </div>
                </div>
              ))}
            </section>
          </div>
          <details className="report-details">
            <summary>
              {tr("Записи периода ·")} {data.entryCount}
            </summary>
            {pager("entries", data.entryCount, tr("Страницы записей"))}
            {data.entries.map((e) => (
              <div key={e.id}>
                <Button variant="ghost" onClick={() => onOpenTask(e.task.id)}>
                  {e.task.title}
                </Button>
                <span>
                  <PersonLink id={e.authorId} name={e.authorName} /> · {shortDuration(e.actualSeconds)}{" "}
                  {tr("в периоде")}
                </span>
                <small>
                  {formatTimeInstant(e.startedAt, data.query.timezone)} —{" "}
                  {formatTimeInstant(e.endedAt, data.query.timezone)}
                </small>
              </div>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
