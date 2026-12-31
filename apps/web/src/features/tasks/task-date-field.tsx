import { currentLanguage, formatDay as formatted, localDateFormat, tr } from "@polka/ui/locale";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "@polka/ui/shadcn";
import { PickerPopup, usePickerPortal } from "./task-pickers-popup.js";

const weekdayLabels = () => [tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")];
const monthLabel = localDateFormat({ month: "long", year: "numeric", timeZone: "UTC" });
const fullLabel = localDateFormat({ dateStyle: "full", timeZone: "UTC" });
function dateOf(iso: string) {
  return new Date(`${iso}T12:00:00.000Z`);
}
function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}
function addDays(iso: string, days: number) {
  const date = dateOf(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDay(date);
}
function addMonths(iso: string, months: number) {
  const date = dateOf(iso);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
  date.setUTCDate(Math.min(day, date.getUTCDate()));
  return isoDay(date);
}
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function parseText(raw: string) {
  const text = raw.trim();
  const local = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
  const us = currentLanguage() === "en" ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text) : null;
  const iso = local
    ? `${local[3]}-${local[2]!.padStart(2, "0")}-${local[1]!.padStart(2, "0")}`
    : us
      ? `${us[3]}-${us[1]!.padStart(2, "0")}-${us[2]!.padStart(2, "0")}`
      : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = dateOf(iso);
  return Number.isFinite(date.getTime()) && isoDay(date) === iso ? iso : null;
}

function MonthGrid({
  value,
  min,
  max,
  onChoose,
}: {
  value: string | null;
  min: string;
  max: string;
  onChoose: (iso: string) => void;
}) {
  const today = localToday();
  const clamp = (day: string) => (day < min ? min : day > max ? max : day);
  const [cursor, setCursor] = useState(() => clamp(value || today));
  const point = clamp(cursor);
  const root = useRef<HTMLDivElement>(null);
  const focusDay = useRef(false);
  const monthStart = point.slice(0, 7) + "-01";
  const offset = (dateOf(monthStart).getUTCDay() + 6) % 7;
  const first = addDays(monthStart, -offset);
  const nextMonth = addMonths(monthStart, 1);
  const monthEnd = addDays(nextMonth, -1);
  const previousValue = useRef(value);
  useEffect(() => {
    if (value && value !== previousValue.current) setCursor(value);
    previousValue.current = value;
  }, [value]);
  useEffect(() => {
    if (focusDay.current)
      root.current
        ?.querySelector<HTMLButtonElement>(`[data-date="${point}"]`)
        ?.focus({ preventScroll: true });
    focusDay.current = false;
  }, [point]);
  const move = (next: string, focus = false) => {
    focusDay.current = focus;
    setCursor(clamp(next));
  };
  const keyDown = (event: KeyboardEvent<HTMLButtonElement>, day: string) => {
    const dow = (dateOf(day).getUTCDay() + 6) % 7;
    const offsets: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -dow,
      End: 6 - dow,
    };
    let next: string;
    if (event.key === "PageUp" || event.key === "PageDown")
      next = addMonths(day, event.key === "PageUp" ? -1 : 1);
    else if (offsets[event.key] !== undefined) next = addDays(day, offsets[event.key]!);
    else return;
    event.preventDefault();
    event.stopPropagation();
    move(next, true);
  };
  const monthHeading = monthLabel.format(dateOf(monthStart)).replace(/ г\.$/, "");
  const choose = (day: string) => {
    setCursor(day);
    onChoose(day);
  };
  return (
    <div ref={root} className="task-mini-calendar" role="group" aria-label={tr("Выбор даты")}>
      <div className="task-month-head">
        <strong aria-live="polite">{monthHeading}</strong>
        <button
          type="button"
          aria-label={tr("Предыдущий месяц")}
          disabled={monthStart <= min}
          onClick={() => move(addMonths(point, -1))}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          type="button"
          aria-label={tr("Следующий месяц")}
          disabled={nextMonth > max}
          onClick={() => move(addMonths(point, 1))}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="task-month-grid">
        {weekdayLabels().map((day) => (
          <span aria-hidden="true" className="task-weekday" key={day}>
            {day}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(first, i);
          return (
            <button
              type="button"
              key={day}
              tabIndex={day === point ? 0 : -1}
              aria-label={fullLabel.format(dateOf(day))}
              aria-pressed={day === value}
              aria-current={day === today ? "date" : undefined}
              disabled={day < min || day > max}
              data-date={day}
              data-outside={day < monthStart || day > monthEnd}
              onKeyDown={(e) => keyDown(e, day)}
              onClick={() => choose(day)}
            >
              {Number(day.slice(-2))}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="task-calendar-today"
        disabled={today < min || today > max}
        onClick={() => choose(today)}
      >
        <CalendarDays size={14} aria-hidden="true" /> {tr("Сегодня")}
      </button>
    </div>
  );
}

export function TaskDateField({
  value,
  onChange,
  disabled,
  label = tr("Срок задачи"),
  min = "2000-01-01",
  max = "2199-12-31",
  onValidityChange,
  initialDraft,
  onDraftChange,
  onDateCommit,
  commitOnBlur = false,
  calendarInline = false,
  calendarButtonLabel,
}: {
  value: string | null;
  onChange: (iso: string | null) => void;
  disabled?: boolean;
  label?: string;
  min?: string;
  max?: string;
  onValidityChange?: (valid: boolean) => void;
  initialDraft?: string | undefined;
  onDraftChange?: (draft: string | null) => void;
  onDateCommit?: (iso: string) => void;
  commitOnBlur?: boolean;
  calendarInline?: boolean;
  calendarButtonLabel?: string;
}) {
  const id = useId();
  const { portal, attach } = usePickerPortal();
  const anchor = useRef<HTMLDivElement>(null);
  const calendarHost = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [inputText, setRaw] = useState<string | null>(initialDraft ?? null);
  const raw = commitOnBlur ? (initialDraft ?? null) : inputText;
  const [touched, setTouched] = useState(initialDraft !== undefined);
  const [expanded, setExpanded] = useState(false);
  const text = raw ?? formatted(value);
  const parsed = parseText(text);
  const issue = !text.trim()
    ? ""
    : !parsed
      ? tr("Введите существующую дату в формате ДД.ММ.ГГГГ.")
      : parsed < min
        ? tr("Укажите дату с {0}.", formatted(min))
        : parsed > max
          ? tr("Укажите дату до {0}.", formatted(max))
          : "";
  const showError = !!issue && (touched || (raw !== null && raw.trim().length >= 10));
  useEffect(() => {
    onValidityChange?.(!issue);
    input.current?.setCustomValidity(issue);
  }, [issue, onValidityChange]);
  const commit = (confirm = false) => {
    if (raw === null) {
      if (confirm && value) onDateCommit?.(value);
      return;
    }
    setTouched(true);
    if (issue) return;
    if (parsed !== value) onChange(parsed);
    else if (commitOnBlur) onDraftChange?.(null);
    if (parsed) onDateCommit?.(parsed);
    setRaw(null);
  };
  const choose = (iso: string) => {
    if (iso !== value) onChange(iso);
    onDateCommit?.(iso);
    if (!commitOnBlur || iso === value) onDraftChange?.(null);
    setRaw(null);
    setTouched(false);
    if (!calendarInline) setExpanded(false);
  };
  const calendar = (
    <div ref={calendarHost} className="task-date-calendar">
      <MonthGrid value={parsed || value} min={min} max={max} onChoose={choose} />
    </div>
  );
  const focusDay = () =>
    calendarHost.current?.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]') ?? null;
  const calendarLabel = calendarButtonLabel ?? tr("Календарь срока");
  return (
    <Popover.Root open={!calendarInline && expanded && !disabled} onOpenChange={setExpanded}>
      <div className="task-property-picker task-date-picker" ref={attach}>
        <label className="task-property-label" htmlFor={id}>
          {label}
        </label>
        <div ref={anchor} className="task-date-input" data-invalid={showError}>
          <input
            ref={input}
            id={id}
            type="text"
            autoComplete="off"
            spellCheck={false}
            placeholder={tr("ДД.ММ.ГГГГ")}
            disabled={disabled}
            aria-invalid={showError}
            aria-describedby={showError ? `${id}-error` : undefined}
            value={text}
            onBlur={() => commit()}
            onChange={(e) => {
              const next = e.target.value;
              setTouched(false);
              if (commitOnBlur) {
                onDraftChange?.(next);
                return;
              }
              setRaw(next);
              const iso = parseText(next);
              const valid = iso !== null && iso >= min && iso <= max;
              onDraftChange?.(!next.trim() || valid ? null : next);
              if (valid && iso !== value) onChange(iso);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit(true);
              }
              if (event.key === "ArrowDown" && event.altKey) {
                event.preventDefault();
                if (calendarInline) focusDay()?.focus();
                else setExpanded(true);
              }
            }}
          />
          {calendarInline ? (
            <button
              type="button"
              disabled={disabled}
              aria-label={calendarLabel}
              onClick={() => focusDay()?.focus()}
            >
              <CalendarDays size={17} aria-hidden="true" />
            </button>
          ) : (
            <Popover.Trigger type="button" disabled={disabled} aria-label={calendarLabel}>
              <CalendarDays size={17} aria-hidden="true" />
            </Popover.Trigger>
          )}
        </div>
        {showError && (
          <p className="task-picker-error" role="alert" id={`${id}-error`}>
            {issue}
          </p>
        )}
        {calendarInline ? (
          !disabled && calendar
        ) : (
          <PickerPopup portal={portal} anchor={anchor} label={calendarLabel} initialFocus={focusDay}>
            {calendar}
          </PickerPopup>
        )}
      </div>
    </Popover.Root>
  );
}
