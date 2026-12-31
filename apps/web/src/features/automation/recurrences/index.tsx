import { localDateFormat, tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Pause, Play, Repeat2, History } from "lucide-react";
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
  RecurrenceConfigSchema,
  RecurrenceCreateSchema,
  RecurrenceCommandSchema,
  type Recurrence,
  type RecurrenceConfig,
  type RecurrenceCreate,
  type RecurrenceCommand,
  type Project,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import "./recurrences.css";
const states = {
  get active() {
    return tr("Работает");
  },
  get paused() {
    return tr("На паузе");
  },
  get suspended() {
    return tr("Нужно внимание");
  },
  get completed() {
    return tr("Завершено");
  },
  get archived() {
    return tr("Архив");
  },
};
const frequencies = {
  get DAILY() {
    return tr("Ежедневно");
  },
  get WEEKLY() {
    return tr("Еженедельно");
  },
  get MONTHLY() {
    return tr("Ежемесячно");
  },
};
function date(instant: string, zone: string) {
  return localDateFormat({
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(instant));
}
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function ProjectRecurrences({
  project,
  projects,
  onOpenTask,
}: {
  project: Project;
  projects: Project[];
  onOpenTask: (id: string) => void;
}) {
  const host = useRef<HTMLElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    [edit, setEdit] = useState<Recurrence | "new" | null>(null),
    [history, setHistory] = useState<Recurrence | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["recurrences", project.id],
    queryFn: ({ pageParam }) => client.recurrences(project.id, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 15000,
  });
  return (
    <section ref={host} className="recurrences" aria-label={tr("Повторяющаяся работа")}>
      <header>
        <div>
          <h2>{tr("Повторения")}</h2>
          <p>{tr("Регулярная работа создаётся из сохранённого шаблона.")}</p>
        </div>
        {project.capabilities.includes("create") && (
          <Button ref={opener} onClick={() => setEdit("new")}>
            <Repeat2 size={16} />
            {tr("Создать повторение")}
          </Button>
        )}
      </header>
      {q.isPending ? (
        <p role="status">{tr("Загружаем расписания…")}</p>
      ) : q.isError ? (
        <p role="alert">
          {explain(q.error, tr("Расписания недоступны"))}{" "}
          <Button variant="outline" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      ) : (
        <>
          <div className="recurrence-list">
            {q.data.pages
              .flatMap((p) => p.schedules)
              .map((s) => (
                <RecurrenceRow
                  key={s.id}
                  schedule={s}
                  onEdit={() => setEdit(s)}
                  onHistory={() => setHistory(s)}
                />
              ))}
          </div>
          {q.data.pages.every((p) => !p.schedules.length) && (
            <div className="recurrence-empty">
              <CalendarClock size={32} />
              <h3>{tr("Работа по расписанию")}</h3>
              <p>
                {tr(
                  "Сначала сохраните задачу или проект как шаблон. Затем выберите дни и время — остальное сделает Полка.",
                )}
              </p>
            </div>
          )}
          {q.hasNextPage && (
            <Button variant="outline" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              {tr("Ещё расписания")}
            </Button>
          )}
        </>
      )}
      {edit && (
        <RecurrenceDialog
          key={edit === "new" ? "new" : edit.id}
          initial={edit === "new" ? null : edit}
          project={project}
          projects={projects}
          container={host.current}
          opener={opener}
          onClose={() => setEdit(null)}
        />
      )}
      {history && (
        <HistoryDialog
          schedule={history}
          container={host.current}
          onClose={() => setHistory(null)}
          onOpenTask={(id) => {
            setHistory(null);
            onOpenTask(id);
          }}
        />
      )}
    </section>
  );
}
function RecurrenceRow({
  schedule: s,
  onEdit,
  onHistory,
}: {
  schedule: Recurrence;
  onEdit: () => void;
  onHistory: () => void;
}) {
  const cache = useQueryClient();
  const refresh = () => void cache.invalidateQueries({ queryKey: ["recurrences", s.projectId] });
  const cmd = useCommand<RecurrenceCommand>((v) => client.commandRecurrence(s.id, v), refresh, refresh);
  return (
    <article className="recurrence-row">
      <span className="recurrence-symbol">
        <Repeat2 size={19} />
      </span>
      <div className="recurrence-body">
        <h3>{s.name}</h3>
        <p>
          {frequencies[s.pattern.frequency]}
          {s.pattern.interval > 1 ? tr(" · интервал {0}", s.pattern.interval) : ""} · {s.pattern.time} ·{" "}
          {s.pattern.timeZone}
        </p>
        <p>
          {s.state === "active" && s.nextAt
            ? tr("Следующий запуск: {0}", date(s.nextAt, s.pattern.timeZone))
            : s.state === "archived"
              ? tr("Новые запуски отключены")
              : s.state === "completed"
                ? tr("Расписание завершено")
                : tr("Запуски приостановлены")}
        </p>
        {s.reason && (
          <p className="recurrence-attention">
            {s.reason === "access_changed"
              ? tr("Изменились права или источник. Проверьте доступ перед возобновлением.")
              : s.reason === "worker_failed"
                ? tr("Запуск не удался после повторных попыток. Проверьте расписание и возобновите его.")
                : tr("Проверьте шаблон, целевую доску и допустимые даты.")}
          </p>
        )}
        {cmd.isError && (
          <p role="alert">
            {explain(cmd.error, tr("Не удалось изменить расписание. Обновите список и повторите."))}
          </p>
        )}
      </div>
      <div className="recurrence-row-actions">
        <span className="recurrence-state" data-state={s.state}>
          {states[s.state]}
        </span>
        <Button size="sm" variant="ghost" onClick={onHistory}>
          <History size={15} />
          {tr("История")}
        </Button>
        {s.canEdit && s.state !== "archived" && (
          <Button size="sm" variant="outline" onClick={onEdit}>
            {tr("Настроить")}
          </Button>
        )}
        {s.canPause && s.state === "active" && (
          <Button
            size="sm"
            variant="outline"
            disabled={cmd.frozen}
            onClick={() =>
              cmd.submit({
                commandId: crypto.randomUUID(),
                expectedVersion: s.version,
                payload: { action: "pause" },
              })
            }
          >
            <Pause size={15} />
            {tr("Пауза")}
          </Button>
        )}
        {s.canEdit && ["paused", "suspended"].includes(s.state) && (
          <Button
            size="sm"
            variant="outline"
            disabled={cmd.frozen}
            onClick={() =>
              cmd.submit({
                commandId: crypto.randomUUID(),
                expectedVersion: s.version,
                payload: { action: "resume" },
              })
            }
          >
            <Play size={15} />
            {tr("Возобновить")}
          </Button>
        )}
        {cmd.isError && cmd.frozen && (
          <Button onClick={() => cmd.submit({} as RecurrenceCommand)}>{tr("Повторить ту же команду")}</Button>
        )}
      </div>
    </article>
  );
}
function RecurrenceDialog({
  initial,
  project,
  projects,
  container,
  opener,
  onClose,
}: {
  initial: Recurrence | null;
  project: Project;
  projects: Project[];
  container: HTMLElement | null;
  opener: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const cache = useQueryClient(),
    [sourceId, setSourceId] = useState(project.id),
    [templateId, setTemplateId] = useState(initial?.templateId ?? ""),
    [name, setName] = useState(initial?.name ?? ""),
    [boardId, setBoardId] = useState(initial?.payload.boardId ?? ""),
    [projectName, setProjectName] = useState(initial?.payload.name ?? ""),
    [offset, setOffset] = useState(String(initial?.payload.dateOffsetDays ?? 0));
  const start = initial?.pattern.startDate ?? today(),
    [pattern, setPattern] = useState(
      initial?.pattern ?? {
        startDate: start,
        endDate: new Date(Date.parse(start) + 30 * 86400000).toISOString().slice(0, 10),
        time: "09:00",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        frequency: "DAILY" as const,
        interval: 1,
        count: null,
        weekdays: [],
        monthDays: [],
        excludeDates: [],
      },
    ),
    [exceptions, setExceptions] = useState(initial?.pattern.excludeDates.join(", ") ?? ""),
    [monthDays, setMonthDays] = useState(initial?.pattern.monthDays.join(", ") ?? ""),
    [archivePrompt, setArchivePrompt] = useState(false),
    [invalid, setInvalid] = useState(""),
    [base, setBase] = useState(initial?.version ?? 1);
  const templates = useInfiniteQuery({
    queryKey: ["work-templates", sourceId],
    queryFn: ({ pageParam }) => client.workTemplates(sourceId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const selected = useQuery({
    queryKey: [
      "work-template",
      templateId,
      initial?.templateId === templateId ? initial.payload.revisionId : undefined,
    ],
    queryFn: () =>
      client.workTemplate(
        templateId,
        initial?.templateId === templateId ? initial.payload.revisionId : undefined,
      ),
    enabled: !!templateId,
  });
  const boards = useQuery({ queryKey: ["boards", project.id], queryFn: () => client.boards(project.id) });
  const split = (v: string) => v.split(/[,;\s]+/).filter(Boolean);
  const draft = {
    name,
    templateId,
    payload: {
      revisionId: selected.data?.revisionId ?? initial?.payload.revisionId,
      ...(selected.data?.kind === "task" ? { projectId: project.id, boardId } : { name: projectName }),
      dateOffsetDays: Number(offset),
    },
    pattern: {
      ...pattern,
      excludeDates: split(exceptions),
      monthDays: pattern.frequency === "MONTHLY" ? split(monthDays).map(Number) : [],
    },
  };
  const parsed = RecurrenceConfigSchema.safeParse(draft),
    preview = useQuery({
      queryKey: ["recurrence-preview", parsed.success ? parsed.data.pattern : null],
      queryFn: () => {
        if (!parsed.success) throw new Error("invalid draft");
        return client.previewRecurrence(
          parsed.data.pattern,
          new Date(Date.parse(parsed.data.pattern.startDate + "T00:00:00Z") - 86400000).toISOString(),
        );
      },
      enabled: parsed.success,
    });
  const done = () => {
      void cache.invalidateQueries({ queryKey: ["recurrences", project.id] });
      onClose();
    },
    refresh = () => void cache.invalidateQueries({ queryKey: ["recurrences", project.id] });
  const create = useCommand<RecurrenceCreate>((v) => client.createRecurrence(project.id, v), done, refresh),
    update = useCommand<RecurrenceCommand>((v) => client.commandRecurrence(initial!.id, v), done, refresh),
    save = initial ? update : create;
  function submit(config: RecurrenceConfig) {
    if (initial)
      update.submit(
        RecurrenceCommandSchema.parse({
          commandId: crypto.randomUUID(),
          expectedVersion: base,
          payload: { action: "configure", config },
        }),
      );
    else create.submit(RecurrenceCreateSchema.parse({ commandId: crypto.randomUUID(), payload: config }));
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !save.frozen) onClose();
      }}
    >
      <DialogContent
        container={container}
        finalFocus={opener}
        className="work-template-dialog recurrence-dialog"
      >
        <DialogHeader>
          <DialogTitle>{initial ? tr("Настроить повторение") : tr("Новое повторение")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Сначала проверьте ближайшие даты. Шаблон фиксируется при сохранении; его последующие изменения не изменят расписание.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="work-template-editor"
          onSubmit={(e) => {
            e.preventDefault();
            if (!parsed.success) {
              setInvalid(parsed.error.issues[0]?.message ?? tr("Проверьте поля"));
              return;
            }
            if (!preview.data?.dates.length || preview.isFetching || preview.isError) {
              setInvalid(tr("Дождитесь предварительного просмотра и проверьте даты"));
              return;
            }
            setInvalid("");
            submit(parsed.data);
          }}
        >
          <fieldset disabled={save.frozen}>
            <legend>{tr("Что создавать")}</legend>
            <label>
              {tr("Название повторения")}
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </label>
            {!initial && (
              <label>
                {tr("Проект с шаблоном")}
                <select
                  value={sourceId}
                  onChange={(e) => {
                    setSourceId(e.target.value);
                    setTemplateId("");
                  }}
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
            )}
            <label>
              {tr("Шаблон")}
              <select
                aria-label={tr("Шаблон")}
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
              >
                <option value="">{tr("Выберите шаблон")}</option>
                {initial &&
                  !templates.data?.pages.some((p) =>
                    p.templates.some((t) => t.id === initial.templateId),
                  ) && (
                    <option value={initial.templateId}>
                      {selected.data?.name ?? tr("Сохранённый шаблон")}
                    </option>
                  )}
                {templates.data?.pages
                  .flatMap((p) => p.templates)
                  .filter((t) => !t.archived && t.canUse && (t.kind === "task" || t.projectId === project.id))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} · {t.kind === "task" ? tr("задача") : tr("проект")}
                    </option>
                  ))}
              </select>
            </label>
            {templates.hasNextPage && (
              <Button type="button" variant="ghost" onClick={() => void templates.fetchNextPage()}>
                {tr("Ещё шаблоны")}
              </Button>
            )}
            {templates.isError && <p role="alert">{explain(templates.error, tr("Шаблоны недоступны"))}</p>}
            {selected.isFetching && <p role="status">{tr("Загружаем состав…")}</p>}
            {selected.isError && <p role="alert">{explain(selected.error, tr("Шаблон недоступен"))}</p>}
            {selected.data && (
              <p>
                {selected.data.taskCount}{" "}
                {tr(
                  "задач. Чек-листы и статусы начнутся заново; файлы, переписка и исполнители не переносятся.",
                )}
              </p>
            )}
            {selected.data?.kind === "task" ? (
              <label>
                {tr("Целевая доска")}
                <select
                  aria-label={tr("Целевая доска")}
                  value={boardId}
                  onChange={(e) => setBoardId(e.target.value)}
                >
                  <option value="">{tr("Выберите доску")}</option>
                  {boards.data
                    ?.filter((b) => !b.archived)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : (
              selected.data?.kind === "project" && (
                <label>
                  {tr("Имя нового проекта")}
                  <Input
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    maxLength={100}
                  />
                </label>
              )
            )}
            <label>
              {tr("Сдвиг дат первого запуска, дней")}
              <Input
                type="number"
                min={-3660}
                max={3660}
                value={offset}
                onChange={(e) => setOffset(e.target.value)}
              />
            </label>
            <p>
              {tr("При следующих запусках даты сдвигаются на число календарных дней от начала расписания.")}
            </p>
          </fieldset>
          <fieldset disabled={save.frozen}>
            <legend>{tr("Когда повторять")}</legend>
            <div className="recurrence-form-grid">
              <label>
                {tr("Начало")}
                <Input
                  type="date"
                  value={pattern.startDate}
                  onChange={(e) => setPattern({ ...pattern, startDate: e.target.value })}
                />
              </label>
              <label>
                {tr("Последний день")}
                <Input
                  type="date"
                  value={pattern.endDate}
                  onChange={(e) => setPattern({ ...pattern, endDate: e.target.value })}
                />
              </label>
              <label>
                {tr("Время")}
                <Input
                  type="time"
                  value={pattern.time}
                  onChange={(e) => setPattern({ ...pattern, time: e.target.value })}
                />
              </label>
              <label>
                {tr("Часовой пояс")}
                <Input
                  value={pattern.timeZone}
                  onChange={(e) => setPattern({ ...pattern, timeZone: e.target.value })}
                  placeholder="UTC"
                  list="recurrence-time-zones"
                />
              </label>
              <datalist id="recurrence-time-zones">
                {["UTC", "Europe/Moscow", "Asia/Bangkok", "Asia/Novosibirsk", "Asia/Yekaterinburg"].map(
                  (z) => (
                    <option key={z} value={z} />
                  ),
                )}
              </datalist>
              <label>
                {tr("Частота")}
                <select
                  aria-label={tr("Частота")}
                  value={pattern.frequency}
                  onChange={(e) =>
                    setPattern({
                      ...pattern,
                      frequency: e.target.value as typeof pattern.frequency,
                      weekdays: [],
                      monthDays: [],
                    })
                  }
                >
                  {Object.entries(frequencies).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("Интервал")}
                <Input
                  type="number"
                  min={1}
                  max={52}
                  value={pattern.interval}
                  onChange={(e) => setPattern({ ...pattern, interval: Number(e.target.value) })}
                />
              </label>
            </div>
            {pattern.frequency === "WEEKLY" && (
              <div className="recurrence-weekdays" aria-label={tr("Дни недели")}>
                {(["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const).map((d, i) => (
                  <label key={d}>
                    <input
                      type="checkbox"
                      checked={pattern.weekdays.includes(d)}
                      onChange={(e) =>
                        setPattern({
                          ...pattern,
                          weekdays: e.target.checked
                            ? [...pattern.weekdays, d]
                            : pattern.weekdays.filter((x) => x !== d),
                        })
                      }
                    />
                    {[tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")][i]}
                  </label>
                ))}
              </div>
            )}
            {pattern.frequency === "MONTHLY" && (
              <label>
                {tr("Дни месяца")}
                <Input
                  value={monthDays}
                  onChange={(e) => setMonthDays(e.target.value)}
                  placeholder={tr("Например: 1, 15, -1 (последний день)")}
                />
              </label>
            )}
            <label>
              {tr("Максимум запусков (необязательно)")}
              <Input
                type="number"
                min={1}
                max={1000}
                value={pattern.count ?? ""}
                onChange={(e) =>
                  setPattern({ ...pattern, count: e.target.value ? Number(e.target.value) : null })
                }
              />
            </label>
            <label>
              {tr("Пропустить даты")}
              <Input
                value={exceptions}
                onChange={(e) => setExceptions(e.target.value)}
                placeholder="2026-12-31, 2027-01-01"
              />
            </label>
            <p>
              {tr(
                "При смене часового пояса сохраняется местное время. Несуществующее время при переходе часов пропускается; при повторяющемся времени — один запуск, в первый раз.",
              )}
            </p>
          </fieldset>
          <div className="recurrence-preview" aria-label={tr("Ближайшие запуски")}>
            <h3>
              <CalendarClock size={17} />
              {tr("Ближайшие запуски")}
            </h3>
            {!parsed.success ? (
              <p>{tr("Заполните шаблон, доску и расписание, чтобы увидеть даты.")}</p>
            ) : preview.isPending ? (
              <p role="status">{tr("Рассчитываем даты…")}</p>
            ) : preview.isError ? (
              <p role="alert">{explain(preview.error, tr("Проверьте даты и часовой пояс"))}</p>
            ) : preview.data?.dates.length ? (
              <ol>
                {preview.data.dates.map((d) => (
                  <li key={d.instant}>
                    {date(d.instant, pattern.timeZone)} <span>{d.date}</span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>{tr("Расписание не содержит запусков.")}</p>
            )}
            <p>
              {tr(
                "После простоя создаём до трёх пропущенных запусков за один проход, остальные сохраняются в очереди.",
              )}
            </p>
          </div>
          {(invalid || save.isError) && (
            <p role="alert">
              {invalid ||
                explain(save.error, tr("Не удалось сохранить. Черновик сохранён в открытой форме."))}
            </p>
          )}
          {initial && save.isError && !save.frozen && (
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                const latest = await client.recurrence(initial.id);
                if (latest) {
                  setBase(latest.version);
                  setInvalid(
                    tr(
                      "Актуальная версия загружена. Ваши поля сохранены; проверьте их перед повторным сохранением.",
                    ),
                  );
                }
              }}
            >
              {tr("Обновить версию, сохранив черновик")}
            </Button>
          )}
          {initial && initial.state !== "archived" && (
            <div className="work-template-actions">
              {archivePrompt ? (
                <>
                  <p>
                    {tr(
                      "Архивировать расписание? Новые запуски прекратятся; созданные задачи и история сохранятся.",
                    )}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={save.frozen}
                    onClick={() =>
                      update.submit({
                        commandId: crypto.randomUUID(),
                        expectedVersion: base,
                        payload: { action: "archive" },
                      })
                    }
                  >
                    {tr("Подтвердить архивирование")}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setArchivePrompt(false)}>
                    {tr("Продолжить настройку")}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={save.frozen}
                  onClick={() => setArchivePrompt(true)}
                >
                  {tr("Архивировать расписание")}
                </Button>
              )}
            </div>
          )}
          <div className="work-template-actions">
            <Button
              type="submit"
              disabled={
                save.frozen ||
                !selected.data ||
                selected.data.archived ||
                !selected.data.canUse ||
                preview.isFetching ||
                !preview.data?.dates.length
              }
            >
              {save.isPending ? tr("Сохраняем…") : tr("Сохранить расписание")}
            </Button>
            {save.isError && save.frozen && (
              <Button
                type="button"
                onClick={() =>
                  initial ? update.submit({} as RecurrenceCommand) : create.submit({} as RecurrenceCreate)
                }
              >
                {tr("Повторить ту же команду")}
              </Button>
            )}
            <Button type="button" variant="ghost" disabled={save.frozen} onClick={onClose}>
              {tr("Отмена")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function HistoryDialog({
  schedule: s,
  container,
  onClose,
  onOpenTask,
}: {
  schedule: Recurrence;
  container: HTMLElement | null;
  onClose: () => void;
  onOpenTask: (id: string) => void;
}) {
  const q = useQuery({
    queryKey: ["recurrence-history", s.id],
    queryFn: () => client.recurrenceHistory(s.id),
    refetchInterval: 15000,
  });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent container={container} className="work-template-dialog">
        <DialogHeader>
          <DialogTitle>{tr("История повторения")}</DialogTitle>
          <DialogDescription>
            {s.name} {tr("· последние 20 запусков")}
          </DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <p role="status">{tr("Загружаем историю…")}</p>
        ) : q.isError ? (
          <p role="alert">
            {explain(q.error, tr("История недоступна"))}{" "}
            <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
          </p>
        ) : (
          <div className="recurrence-history">
            {!q.data.runs.length && <p>{tr("Запусков ещё не было.")}</p>}
            {q.data.runs.map((o) => (
              <article key={o.id}>
                <strong>{date(o.instant, s.pattern.timeZone)}</strong>
                <span>
                  {o.state === "completed"
                    ? tr("Создано")
                    : o.state === "cancelled"
                      ? tr("Отменено")
                      : tr("Ожидает")}
                </span>
                {o.result?.rootTaskIds[0] && (
                  <Button variant="outline" size="sm" onClick={() => onOpenTask(o.result!.rootTaskIds[0]!)}>
                    {tr("Открыть задачу")}
                  </Button>
                )}
              </article>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
