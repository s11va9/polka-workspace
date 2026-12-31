import { currentLanguage, localDateFormat, tr } from "@polka/ui/locale";
import { ClockChips } from "./systemstickers/index.js";
import { useEffect, type RefObject, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Project,
  Task,
  TaskCard,
  FieldDefinition,
  FieldOption,
  FieldValue,
  FieldType,
  FieldColor,
  TaskFieldValue,
  CreateField,
  UpdateField,
} from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { ArrowDown, ArrowUp, ExternalLink, Plus, SlidersHorizontal } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import "./fields.css";
// F-011: custom fields of a project. One definition list per project feeds the settings, the task card
// and the stickers on board cards; values are saved with the rest of the card.
export const fieldTypes: Record<FieldType, string> = {
  get text() {
    return tr("Текст");
  },
  get number() {
    return tr("Число");
  },
  get date() {
    return tr("Дата");
  },
  get select() {
    return tr("Список");
  },
  get multiselect() {
    return tr("Несколько из списка");
  },
  get person() {
    return tr("Человек");
  },
  get checkbox() {
    return tr("Флажок");
  },
  get url() {
    return tr("Ссылка");
  },
  get sprint() {
    return tr("Спринт");
  },
};
const colors: Record<FieldColor, string> = {
  get gray() {
    return tr("Серый");
  },
  get blue() {
    return tr("Синий");
  },
  get green() {
    return tr("Зелёный");
  },
  get yellow() {
    return tr("Жёлтый");
  },
  get orange() {
    return tr("Оранжевый");
  },
  get red() {
    return tr("Красный");
  },
  get purple() {
    return tr("Фиолетовый");
  },
};
const palette = Object.keys(colors) as FieldColor[];
const choice = (type: FieldType) => type === "select" || type === "multiselect" || type === "sprint";
export function useFields(projectId: string) {
  return useQuery({ queryKey: ["task-fields", projectId], queryFn: () => client.fields(projectId) });
}
const day = (value: string) =>
  localDateFormat({ day: "numeric", month: "short", year: "numeric" }).format(new Date(value + "T12:00:00"));
type Chip = { key: string; text: string; label: string; color?: FieldColor; muted?: boolean };
function chips(field: FieldDefinition, value: TaskFieldValue): Chip[] {
  const option = (id: unknown) => field.options.find((o) => o.id === id);
  const named = (text: string, muted = false): Chip[] => [
    { key: field.id, text: `${field.name}: ${text}`, label: `${field.name}: ${text}`, muted },
  ];
  switch (field.type) {
    case "sprint":
    case "select":
    case "multiselect":
      return (Array.isArray(value.value) ? value.value : [value.value]).flatMap((id) => {
        const o = option(id);
        return o
          ? [
              {
                key: field.id + o.id,
                text: o.label,
                label: `${field.name}: ${o.label}${o.startDate && o.endDate ? " · " + (o.startDate === o.endDate ? day(o.startDate) : day(o.startDate) + "–" + day(o.endDate)) : ""}${o.archived ? tr(" (вариант в архиве)") : ""}`,
                color: o.color,
                muted: o.archived,
              },
            ]
          : [];
      });
    case "checkbox":
      return value.value === true
        ? [{ key: field.id, text: "✓ " + field.name, label: tr("{0}: да", field.name) }]
        : [];
    case "person":
      return named(value.person?.name ?? tr("участник"), !value.person?.active);
    case "date":
      return named(day(String(value.value)));
    case "number":
      return named(Number(value.value).toLocaleString(currentLanguage()));
    case "url":
      return named(URL.canParse(String(value.value)) ? new URL(String(value.value)).hostname : tr("ссылка"));
    case "text":
      return named(String(value.value));
  }
}
// Stickers: values of the fields shown on board cards, in the order of the fields.
export function Stickers({ task, project }: { task: Task; project: Project }) {
  const fields = useFields(project.id);
  if ((!task.stickers?.length || !fields.data) && !task.clocks?.some((c) => c.state !== "disabled"))
    return null;
  const items = (task.stickers ?? []).flatMap((value) => {
    const field = fields.data?.find((f) => f.id === value.fieldId);
    return field ? chips(field, value) : [];
  });
  if (!items.length && !task.clocks?.some((c) => c.state !== "disabled")) return null;
  return (
    <>
      <ClockChips task={task} />
      <ul className="task-stickers" aria-label={tr("Стикеры задачи {0}", task.title)}>
        {items.map((chip) => (
          <li
            key={chip.key}
            className={`task-sticker ${chip.color ?? "plain"} ${chip.muted ? "muted" : ""}`}
            title={chip.label}
          >
            <span aria-hidden="true">{chip.text}</span>
            <span className="sr-only">{chip.label}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
type Person = { id: string; name: string };
// Editors of the active fields inside the task card; changes go to the card's draft.
export function FieldEditors({
  project,
  card,
  edits,
  onChange,
  disabled,
  people,
}: {
  project: Project;
  card: TaskCard;
  edits: Record<string, FieldValue | null> | undefined;
  onChange: (fieldId: string, value: FieldValue | null) => void;
  disabled: boolean;
  people: Person[];
}) {
  const fields = useFields(project.id);
  if (fields.isPending) return <p aria-live="polite">{tr("Загружаем поля…")}</p>;
  if (fields.isError)
    return (
      <p role="alert">
        {tr("Поля проекта недоступны.")}{" "}
        <Button onClick={() => void fields.refetch()}>{tr("Повторить")}</Button>
      </p>
    );
  const active = fields.data.filter((f) => !f.archived);
  // Without fields the card still says where they come from: stickers start in the board settings.
  if (!active.length)
    return (
      <section className="task-card-custom" aria-label={tr("Поля задачи")}>
        <h3>{tr("Стикеры")}</h3>
        <p className="task-field-hint">
          {project.capabilities.includes("manage_structure")
            ? tr(
                "В проекте пока нет полей. Добавьте их кнопкой «Поля и стикеры» над доской: поля с отметкой «на карточке» станут стикерами.",
              )
            : tr("В проекте пока нет полей.")}
        </p>
      </section>
    );
  const stored = (id: string) => card.fields?.find((v) => v.fieldId === id);
  // These names identify the legacy stock fields created by migration 0012.
  // Switching interface language must never change which fields are collapsed.
  const optional = active.filter(
    (f) =>
      ((f.type === "text" && f.name === "Текст") || (f.type === "number" && f.name === "Число")) &&
      stored(f.id)?.value == null,
  );
  const primary = active.filter((f) => !optional.includes(f));
  const editor = (field: FieldDefinition) => (
    <FieldEditor
      key={field.id}
      field={field}
      value={edits?.[field.id] !== undefined ? edits[field.id]! : (stored(field.id)?.value ?? null)}
      saved={stored(field.id)}
      onChange={(value) => onChange(field.id, value)}
      disabled={disabled}
      people={people}
    />
  );
  return (
    <section className="task-card-custom" aria-label={tr("Поля задачи")}>
      <h3>{tr("Стикеры")}</h3>
      <div className="task-card-custom-grid">{primary.map(editor)}</div>
      {optional.length > 0 && (
        <details className="task-optional-fields">
          <summary>
            {tr("Дополнительные стикеры ·")} {optional.length}
          </summary>
          <div className="task-card-custom-grid">{optional.map(editor)}</div>
        </details>
      )}
    </section>
  );
}
export function FieldEditor({
  field,
  value,
  saved,
  onChange,
  disabled,
  people,
}: {
  field: FieldDefinition;
  value: FieldValue | null;
  saved: TaskFieldValue | undefined;
  onChange: (value: FieldValue | null) => void;
  disabled: boolean;
  people: Person[];
}) {
  const text = typeof value === "string" ? value : "";
  const usable = (o: FieldOption) =>
    !o.archived || (Array.isArray(value) ? value.includes(o.id) : value === o.id);
  const optionLabel = (o: FieldOption) =>
    o.label +
    (o.startDate && o.endDate ? ` (${o.startDate} — ${o.endDate})` : "") +
    (o.archived ? tr(" (в архиве)") : "");
  switch (field.type) {
    case "checkbox":
      return (
        <label className="task-field-check">
          <input
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
          {field.name}
        </label>
      );
    case "multiselect": {
      const chosen = Array.isArray(value) ? value : [];
      return (
        <fieldset className="task-field-multi" disabled={disabled}>
          <legend>{field.name}</legend>
          {field.options.filter(usable).map((o) => (
            <label key={o.id} className={`task-sticker ${o.color}`}>
              <input
                type="checkbox"
                checked={chosen.includes(o.id)}
                onChange={(e) => {
                  const next = e.target.checked ? [...chosen, o.id] : chosen.filter((id) => id !== o.id);
                  onChange(next.length ? next : null);
                }}
              />
              {optionLabel(o)}
            </label>
          ))}
          {!field.options.some(usable) && <span className="task-field-hint">{tr("Вариантов пока нет")}</span>}
        </fieldset>
      );
    }
  }
  return (
    <label className="task-field">
      {field.name}
      {field.type === "select" || field.type === "sprint" ? (
        <select
          aria-label={field.name}
          value={text}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">{tr("Не выбрано")}</option>
          {field.options.filter(usable).map((o) => (
            <option key={o.id} value={o.id}>
              {optionLabel(o)}
            </option>
          ))}
        </select>
      ) : field.type === "person" ? (
        <select
          aria-label={field.name}
          value={text}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">{tr("Не выбран")}</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          {text && !people.some((p) => p.id === text) && (
            <option value={text}>
              {(saved?.value === text ? saved.person?.name : undefined) ?? tr("Участник")}{" "}
              {tr("· не в проекте")}
            </option>
          )}
        </select>
      ) : field.type === "number" ? (
        <Input
          aria-label={field.name}
          type="number"
          inputMode="decimal"
          value={typeof value === "number" ? String(value) : ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        />
      ) : field.type === "date" ? (
        <Input
          aria-label={field.name}
          type="date"
          min="2000-01-01"
          max="2199-12-31"
          value={text}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value || null)}
        />
      ) : (
        <span className="task-field-line">
          <Input
            aria-label={field.name}
            type={field.type === "url" ? "url" : "text"}
            maxLength={field.type === "url" ? 2000 : 1000}
            placeholder={field.type === "url" ? "https://" : undefined}
            value={text}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value.trim() ? e.target.value : null)}
          />
          {field.type === "url" && typeof saved?.value === "string" && /^https?:\/\//i.test(saved.value) && (
            <a
              href={saved.value}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={tr("Открыть ссылку {0}", field.name)}
            >
              <ExternalLink size={14} />
            </a>
          )}
        </span>
      )}
    </label>
  );
}
// The same command ID while the same input is retried after a lost reply; a new input gets a new one.
function useCommandId() {
  const held = useRef<{ fingerprint: string; id: string } | null>(null);
  return (input: unknown) => {
    const fingerprint = JSON.stringify(input);
    if (held.current?.fingerprint !== fingerprint) held.current = { fingerprint, id: crypto.randomUUID() };
    return held.current.id;
  };
}
function useSchemaChange(project: Project, setError: (message: string) => void) {
  const cache = useQueryClient();
  return () => {
    setError("");
    for (const key of ["task-fields", "tasks", "task-card"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
}
const failure = (e: unknown, fallback: string) =>
  e instanceof ApiError && e.status === 409
    ? explain(e, tr("Поля уже изменили. Показаны текущие данные — повторите действие."))
    : explain(e, fallback);
// Settings of the project's fields. Without manage_structure they are shown read-only.
export function FieldSettings({
  project,
  requestOpen = 0,
  returnFocus,
}: {
  project: Project;
  requestOpen?: number;
  returnFocus?: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (requestOpen) setOpen(true);
  }, [requestOpen]);
  const host = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        hidden={!!returnFocus}
        ref={opener}
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <SlidersHorizontal size={14} />
        {tr("Поля и стикеры")}
      </Button>
      <div ref={host} className="shell-dialog-host" />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={host}
          finalFocus={returnFocus ?? opener}
          className="task-fields-dialog"
          closeLabel={tr("Закрыть поля и стикеры")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Поля и стикеры")}</DialogTitle>
            <DialogDescription>
              {tr(
                "Поля есть у каждой задачи проекта. Отмеченные «на карточке» видны на доске как стикеры. Изменение поля не удаляет заполненные значения.",
              )}
            </DialogDescription>
          </DialogHeader>
          {open && <SettingsBody project={project} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
function SettingsBody({ project }: { project: Project }) {
  const fields = useFields(project.id);
  const [error, setError] = useState("");
  const manage = project.capabilities.includes("manage_structure");
  const done = useSchemaChange(project, setError);
  const orderId = useCommandId();
  const order = useMutation({
    mutationFn: (fieldIds: string[]) =>
      client.orderFields(project.id, { commandId: orderId(fieldIds), payload: { fieldIds } }),
    onSuccess: done,
    onError: (e) => {
      setError(failure(e, tr("Не удалось изменить порядок. Повторите.")));
      void fields.refetch();
    },
  });
  if (fields.isPending) return <p aria-live="polite">{tr("Загружаем поля…")}</p>;
  if (fields.isError)
    return (
      <p role="alert">
        {tr("Поля недоступны.")} <Button onClick={() => void fields.refetch()}>{tr("Повторить")}</Button>
      </p>
    );
  const ids = fields.data.map((f) => f.id);
  const move = (index: number, by: -1 | 1) => {
    const next = [...ids];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    order.mutate(next);
  };
  return (
    <div className="task-fields-settings">
      {error && (
        <p role="alert" className="task-card-error">
          {error}
        </p>
      )}
      <StickerCatalog />
      {manage && <CreateFieldForm project={project} onDone={done} />}
      {!fields.data.length && <p className="task-field-hint">{tr("Полей пока нет.")}</p>}
      <ul aria-label={tr("Поля проекта")}>
        {fields.data.map((field, index) => (
          <li key={field.id} className={field.archived ? "archived" : ""}>
            <FieldSettingsRow
              key={field.version}
              project={project}
              field={field}
              manage={manage}
              onDone={done}
              onError={setError}
            />
            {manage && (
              <span className="task-field-order">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr("Поднять поле {0}", field.name)}
                  disabled={order.isPending || index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={13} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={tr("Опустить поле {0}", field.name)}
                  disabled={order.isPending || index === ids.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={13} />
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
function CreateFieldForm({ project, onDone }: { project: Project; onDone: () => void }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("select");
  const [onCard, setOnCard] = useState(true);
  const [options, setOptions] = useState("");
  const [error, setError] = useState("");
  const commandId = useCommandId();
  const labels = options
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const create = useMutation({
    mutationFn: (input: CreateField) =>
      client.createField(
        project.id,
        JSON.parse(JSON.stringify(input)) as Parameters<typeof client.createField>[1],
      ),
    onSuccess: () => {
      setName("");
      setOptions("");
      setError("");
      onDone();
    },
    onError: (e) => setError(failure(e, tr("Не удалось добавить поле. Ввод сохранён — повторите."))),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const payload: CreateField["payload"] = {
      name: name.trim(),
      type,
      showOnCard: onCard,
      ...(choice(type) && type !== "sprint" && labels.length
        ? { options: labels.map((label, i) => ({ label, color: palette[(i + 1) % palette.length]! })) }
        : {}),
    };
    create.mutate({ commandId: commandId(payload), payload });
  };
  return (
    <form className="task-field-create" onSubmit={submit} aria-label={tr("Новое поле")}>
      <label>
        {tr("Название")}
        <Input
          value={name}
          maxLength={60}
          disabled={create.isPending}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        {tr("Тип")}
        <select
          value={type}
          disabled={create.isPending}
          onChange={(e) => setType(e.target.value as FieldType)}
        >
          {Object.entries(fieldTypes).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      {choice(type) && type !== "sprint" && (
        <label className="wide">
          {tr("Варианты, по одному в строке")}
          <textarea
            rows={3}
            value={options}
            disabled={create.isPending}
            onChange={(e) => setOptions(e.target.value)}
          />
        </label>
      )}
      <label className="task-field-check">
        <input
          type="checkbox"
          checked={onCard}
          disabled={create.isPending}
          onChange={(e) => setOnCard(e.target.checked)}
        />
        {tr("Показывать на карточке")}
      </label>
      {error && (
        <p role="alert" className="task-card-error wide">
          {error}
        </p>
      )}
      <Button type="submit" disabled={create.isPending || !name.trim()}>
        <Plus size={14} />
        {create.isPending ? tr("Добавляем…") : tr("Добавить поле")}
      </Button>
    </form>
  );
}
type OptionDraft = {
  id?: string;
  label: string;
  color: FieldColor;
  archived: boolean;
  startDate?: string | undefined;
  endDate?: string | undefined;
};
function FieldSettingsRow({
  project,
  field,
  manage,
  onDone,
  onError,
}: {
  project: Project;
  field: FieldDefinition;
  manage: boolean;
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(field.name);
  const [onCard, setOnCard] = useState(field.showOnCard);
  const [options, setOptions] = useState<OptionDraft[]>(field.options);
  const [added, setAdded] = useState("");
  const commandId = useCommandId();
  const update = useMutation({
    mutationFn: (payload: UpdateField["payload"]) =>
      client.updateField(
        project.id,
        field.id,
        JSON.parse(
          JSON.stringify({
            commandId: commandId([field.version, payload]),
            expectedVersion: field.version,
            payload,
          }),
        ) as Parameters<typeof client.updateField>[2],
      ),
    onSuccess: onDone,
    onError: (e) => {
      onError(failure(e, tr("Не удалось изменить поле «{0}». Ввод сохранён — повторите.", field.name)));
    },
  });
  const changed =
    name.trim() !== field.name ||
    onCard !== field.showOnCard ||
    JSON.stringify(options) !== JSON.stringify(field.options);
  const save = () =>
    update.mutate({
      ...(name.trim() !== field.name ? { name: name.trim() } : {}),
      ...(onCard !== field.showOnCard ? { showOnCard: onCard } : {}),
      ...(JSON.stringify(options) !== JSON.stringify(field.options)
        ? {
            options: options.map(({ id, label, color, archived, startDate, endDate }) => ({
              ...(id ? { id } : {}),
              label,
              color,
              archived,
              ...(startDate ? { startDate } : {}),
              ...(endDate ? { endDate } : {}),
            })),
          }
        : {}),
    });
  const busy = update.isPending || !manage;
  const optionAt = (index: number, change: Partial<OptionDraft>) =>
    setOptions((all) => all.map((o, i) => (i === index ? { ...o, ...change } : o)));
  return (
    <div className="task-field-row">
      <div className="task-field-row-head">
        {manage && !field.archived ? (
          <Input
            aria-label={tr("Название поля {0}", field.name)}
            value={name}
            maxLength={60}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        ) : (
          <b>{field.name}</b>
        )}
        <span className="task-field-type">{fieldTypes[field.type]}</span>
        {field.archived && <span className="task-field-type">{tr("в архиве")}</span>}
      </div>
      {!field.archived && (
        <label className="task-field-check">
          <input
            type="checkbox"
            checked={onCard}
            disabled={busy}
            onChange={(e) => setOnCard(e.target.checked)}
          />
          {tr("На карточке")}
        </label>
      )}
      {choice(field.type) && !field.archived && (
        <ul className="task-field-options" aria-label={tr("Варианты поля {0}", field.name)}>
          {options.map((o, i) => (
            <li key={o.id ?? "new" + i} className={o.archived ? "archived" : ""}>
              <span className={`task-sticker ${o.color}`} aria-hidden="true">
                ●
              </span>
              {field.type === "sprint" && (
                <span className="task-sprint-dates">
                  <Input
                    type="date"
                    min="2000-01-01"
                    max="2199-12-31"
                    aria-label={tr("Начало спринта {0}", o.label)}
                    value={o.startDate ?? ""}
                    disabled={busy || o.archived}
                    onChange={(e) => optionAt(i, { startDate: e.target.value })}
                  />
                  <Input
                    type="date"
                    min="2000-01-01"
                    max="2199-12-31"
                    aria-label={tr("Окончание спринта {0}", o.label)}
                    value={o.endDate ?? ""}
                    disabled={busy || o.archived}
                    onChange={(e) => optionAt(i, { endDate: e.target.value })}
                  />
                </span>
              )}
              {manage ? (
                <>
                  <Input
                    aria-label={tr("Вариант {0}", o.label)}
                    value={o.label}
                    maxLength={40}
                    disabled={busy}
                    onChange={(e) => optionAt(i, { label: e.target.value })}
                  />
                  <select
                    aria-label={tr("Цвет варианта {0}", o.label)}
                    value={o.color}
                    disabled={busy}
                    onChange={(e) => optionAt(i, { color: e.target.value as FieldColor })}
                  >
                    {palette.map((c) => (
                      <option key={c} value={c}>
                        {colors[c]}
                      </option>
                    ))}
                  </select>
                  {o.id ? (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => optionAt(i, { archived: !o.archived })}
                    >
                      {o.archived ? tr("Вернуть") : tr("В архив")}
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      onClick={() => setOptions((all) => all.filter((_, j) => j !== i))}
                    >
                      {tr("Убрать")}
                    </Button>
                  )}
                </>
              ) : (
                <span>
                  {o.label}
                  {o.archived ? tr(" (в архиве)") : ""}
                </span>
              )}
            </li>
          ))}
          {manage && (
            <li className="task-field-option-new">
              <Input
                aria-label={tr("Новый вариант поля {0}", field.name)}
                placeholder={tr("Новый вариант")}
                value={added}
                maxLength={40}
                disabled={busy}
                onChange={(e) => setAdded(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={busy || !added.trim()}
                onClick={() => {
                  setOptions((all) => [
                    ...all,
                    { label: added.trim(), color: palette[all.length % palette.length]!, archived: false },
                  ]);
                  setAdded("");
                }}
              >
                {tr("Добавить вариант")}
              </Button>
            </li>
          )}
        </ul>
      )}
      {manage && (
        <div className="task-field-row-actions">
          {!field.archived && (
            <Button disabled={busy || !changed || !name.trim()} onClick={save}>
              {tr("Сохранить поле")}
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => update.mutate({ archived: !field.archived })}
          >
            {field.archived ? tr("Вернуть поле") : tr("В архив")}
          </Button>
        </div>
      )}
    </div>
  );
}

function StickerCatalog() {
  const catalog = [
    [tr("Исполнитель"), tr("Готово"), tr("Участники задачи; без копии в полях.")],
    [tr("Приоритет"), tr("Готово"), tr("Существующий приоритет задачи.")],
    [tr("Срок"), tr("Готово"), tr("Начало и окончание задачи, личные напоминания.")],
    [tr("Состояния"), tr("Готово"), tr("Сложность по умолчанию, свои списки и цвета.")],
    [tr("Свободный текст"), tr("Готово"), tr("Поле «Текст» по умолчанию.")],
    [tr("Число"), tr("Готово"), tr("Поле по умолчанию и точные суммы по задачам колонки с учётом фильтров.")],
    [tr("Спринт"), tr("Готово"), tr("Общие интервалы дат и динамический фильтр текущего спринта.")],
    [tr("Секундомер"), tr("Готово"), tr("Командный отсчёт, пауза и остановка при завершении задачи.")],
    [tr("Таймер"), tr("Готово"), tr("Обратный отсчёт, пауза и сброс; состояние хранится на сервере.")],
    [tr("Таймтрекинг"), tr("Готово"), tr("Личные рабочие сессии, факты и оценки в разделе «План и время».")],
  ];
  return (
    <details className="sticker-catalog">
      <summary>{tr("Стандартные стикеры")}</summary>
      <ul>
        {catalog.map(([name, status, description]) => (
          <li key={name}>
            <b>{name}</b>
            <span>{status}</span>
            <small>{description}</small>
          </li>
        ))}
      </ul>
    </details>
  );
}
