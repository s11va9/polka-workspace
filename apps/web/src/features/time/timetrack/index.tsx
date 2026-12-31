import { tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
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
  CreateTimeEntrySchema,
  CorrectTimeEntrySchema,
  type TaskCard,
  type TimeEntry,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import { DurationFields, durationParts, durationValue, formatTimeInstant } from "../duration.js";
import { formatCount } from "../../shared/format.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import { refreshTimeRecords } from "./task-work-timer.js";
import "./time.css";
const format = (value: number | string) => {
  const s = BigInt(value);
  return tr("{0}ч {1}м {2}с", s / 3600n, (s % 3600n) / 60n, s % 60n);
};
const local = (instant: string) => {
  const d = new Date(instant);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
};
export function TimePanel({ card, me, canEdit }: { card: TaskCard; me: string; canEdit: boolean }) {
  const host = useRef<HTMLDivElement>(null),
    cache = useQueryClient(),
    [cursor, setCursor] = useState<string | undefined>(),
    [editing, setEditing] = useState<TimeEntry | "new" | null>(null);
  const q = useQuery({
    queryKey: ["time-entries", card.id, cursor],
    queryFn: () => client.taskTime(card.id, cursor),
  });
  const refresh = () => refreshTimeRecords(cache);
  return (
    <div className="time-panel" aria-label={tr("Учёт времени задачи")} ref={host}>
      <h3>
        {tr("Учёт времени")} <span>{q.data && !q.isError ? format(q.data.totalSeconds) : ""}</span>
      </h3>
      <p className="time-muted">{tr("Записи о вашей работе входят в отчёт проекта.")}</p>
      {q.isPending && <p role="status">{tr("Загружаем трудозатраты…")}</p>}
      {q.isError && (
        <p role="alert">
          {explain(q.error, tr("Записи недоступны"))}{" "}
          <Button
            variant="ghost"
            onClick={() => {
              setCursor(undefined);
              void q.refetch();
            }}
          >
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {canEdit && (
        <Button variant="ghost" onClick={() => setEditing("new")}>
          {tr("Добавить время вручную")}
        </Button>
      )}
      {q.data && !q.isError && (
        <>
          <p className="time-muted">
            {formatCount(q.data.totalEntries, "record")} {tr("· исправления доступны только автору")}
          </p>
          {q.data.entries.length === 0 && <p className="time-muted">{tr("Факт времени пока не записан.")}</p>}
          {q.data.entries.map((e) => (
            <article key={e.id} className="time-entry" data-voided={e.voided}>
              <div>
                <strong>
                  {format(e.durationSeconds)}
                  {e.voided ? tr(" · исключено из итога") : ""}
                </strong>
                <p>
                  {formatTimeInstant(e.startedAt)} ·{" "}
                  {e.authorId === me ? tr("Моя запись") : tr("Участник проекта")}
                  {e.timerId ? tr(" · таймер") : ""}
                </p>
                {e.note && <p>{e.note}</p>}
              </div>
              {canEdit && e.authorId === me && (
                <Button variant="ghost" size="sm" onClick={() => setEditing(e)}>
                  {tr("Исправить")}
                </Button>
              )}
            </article>
          ))}
          <div>
            <Button variant="ghost" disabled={!cursor} onClick={() => setCursor(undefined)}>
              {tr("Первые записи")}
            </Button>
            <Button
              variant="ghost"
              disabled={!q.data.nextCursor}
              onClick={() => setCursor(q.data!.nextCursor ?? undefined)}
            >
              {tr("Следующие записи")}
            </Button>
          </div>
        </>
      )}
      {editing && !q.isError && (
        <EntryEdit
          key={editing === "new" ? "new" : editing.id}
          taskId={card.id}
          entry={editing === "new" ? null : editing}
          container={host}
          onClose={() => setEditing(null)}
          refresh={refresh}
        />
      )}
    </div>
  );
}
function EntryEdit({
  taskId,
  entry,
  container,
  onClose,
  refresh,
}: {
  taskId: string;
  entry: TimeEntry | null;
  container: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  refresh: () => void;
}) {
  const [originalStart] = useState(() =>
    local(entry?.startedAt ?? new Date(Date.now() - 3600000).toISOString()),
  );
  const [day, setDay] = useState<string | null>(originalStart.slice(0, 10)),
    [clock, setClock] = useState(originalStart.slice(11)),
    [duration, setDuration] = useState(() => durationParts(entry?.durationSeconds ?? 3600)),
    [note, setNote] = useState(entry?.note ?? ""),
    [reason, setReason] = useState(""),
    [voided, setVoided] = useState(entry?.voided ?? false),
    [error, setError] = useState(""),
    [expectedVersion, setExpectedVersion] = useState(entry?.version ?? 1);
  const current = useQuery({
    queryKey: ["time-entry", entry?.id],
    queryFn: () => client.timeEntry(entry!.id),
    enabled: Boolean(entry),
  });
  const op = useCommand(
    (
      input:
        | { kind: "new"; value: Parameters<typeof client.createTimeEntry>[1] }
        | { kind: "correct"; value: Parameters<typeof client.correctTimeEntry>[1] },
    ) =>
      input.kind === "new"
        ? client.createTimeEntry(taskId, input.value)
        : client.correctTimeEntry(entry!.id, input.value),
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
      <DialogContent container={container.current}>
        <DialogHeader>
          <DialogTitle>{entry ? tr("Исправить трудозатраты") : tr("Добавить трудозатраты")}</DialogTitle>
          <DialogDescription>
            {tr("Начало работы по местному времени (")}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}).
          </DialogDescription>
        </DialogHeader>
        <form
          className="time-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError("");
            const match = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(clock.trim());
            if (!day || !match || Number(match[1]) > 23) {
              setError(tr("Укажите дату и время начала в 24-часовом формате."));
              return;
            }
            const start = day + "T" + match[1]!.padStart(2, "0") + ":" + match[2] + ":" + (match[3] ?? "00");
            // A repeated local hour during a DST change still refers to the original instant.
            const date = new Date(entry && start === originalStart ? entry.startedAt : start);
            if (!Number.isFinite(date.getTime()) || local(date.toISOString()) !== start) {
              setError(tr("Такого местного времени нет. Уточните дату и время начала."));
              return;
            }
            const seconds = durationValue(duration);
            if (
              seconds === null ||
              (seconds !== entry?.durationSeconds &&
                (!Number.isInteger(seconds) || seconds < 1 || seconds > 86400))
            ) {
              setError(
                tr(
                  "Длительность записи должна быть от 1 секунды до 24 часов. Минуты и секунды — от 0 до 59.",
                ),
              );
              return;
            }
            const payload = { startedAt: date.toISOString(), durationSeconds: seconds, note };
            if (entry) {
              const value = {
                commandId: crypto.randomUUID(),
                expectedVersion,
                payload: {
                  ...payload,
                  ...(seconds === entry.durationSeconds ? { durationSeconds: undefined } : {}),
                  reason,
                  voided,
                },
              };
              const parsed = CorrectTimeEntrySchema.safeParse(value);
              if (!parsed.success) {
                setError(tr("Проверьте начало работы и укажите причину исправления."));
                return;
              }
              op.submit({ kind: "correct", value: parsed.data });
            } else {
              const parsed = CreateTimeEntrySchema.safeParse({
                commandId: crypto.randomUUID(),
                payload: { ...payload, ...(!note ? { note: undefined } : {}) },
              });
              if (!parsed.success) {
                setError(tr("Проверьте дату начала и комментарий."));
                return;
              }
              op.submit({ kind: "new", value: parsed.data });
            }
          }}
        >
          <div className="time-start">
            <TaskDateField
              label={tr("Дата начала")}
              calendarButtonLabel={tr("Календарь начала")}
              value={day}
              onChange={setDay}
              disabled={op.frozen}
            />
            <label>
              {tr("Время начала")}
              <Input
                type="text"
                autoComplete="off"
                placeholder={tr("ЧЧ:ММ")}
                value={clock}
                disabled={op.frozen}
                onChange={(e) => setClock(e.target.value)}
              />
            </label>
          </div>
          <DurationFields
            label={tr("Длительность")}
            value={duration}
            onChange={setDuration}
            disabled={op.frozen}
          />
          <label>
            {tr("Комментарий")}
            <Input
              aria-label={tr("Комментарий трудозатрат")}
              value={note}
              maxLength={1000}
              disabled={op.frozen}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {entry && (
            <>
              <label>
                {tr("Причина исправления")}
                <Input
                  aria-label={tr("Причина исправления")}
                  value={reason}
                  maxLength={500}
                  disabled={op.frozen}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  aria-label={tr("Исключить из итога")}
                  checked={voided}
                  disabled={op.frozen}
                  onChange={(e) => setVoided(e.target.checked)}
                />{" "}
                {tr("Исключить из итога, сохранив историю")}
              </label>
            </>
          )}
          {entry && current.data && current.data.version !== expectedVersion && (
            <p role="alert">
              {tr("Запись изменена. Сейчас")} {format(current.data.durationSeconds)} · {current.data.note}{" "}
              {tr("· версия")} {current.data.version}
              {tr(". Черновик сохранён.")}
              <Button
                type="button"
                variant="outline"
                disabled={op.frozen}
                onClick={() => setExpectedVersion(current.data!.version)}
              >
                {tr("Использовать текущую версию")}
              </Button>
            </p>
          )}
          {entry && current.isError && (
            <p role="alert">
              {tr("Запись недоступна.")}{" "}
              <Button type="button" onClick={() => void current.refetch()}>
                {tr("Повторить")}
              </Button>
            </p>
          )}
          {(error || op.error) && (
            <p role="alert">
              {error || explain(op.error, tr("Запись не сохранена. Черновик сохранён"))}
              {entry && op.error && !op.frozen && (
                <Button type="button" variant="ghost" onClick={onClose}>
                  {tr("Закрыть и перечитать запись")}
                </Button>
              )}
            </p>
          )}
          <Button
            type="submit"
            disabled={op.isPending || (Boolean(entry) && (current.isPending || current.isError))}
          >
            {op.frozen ? tr("Повторить исходную команду") : tr("Сохранить время")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
