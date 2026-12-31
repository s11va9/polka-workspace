import { DomainError } from "@polka/kernel";
import {
  MAX_ACTIVE_FIELDS,
  MAX_CHOICES,
  MAX_FIELDS,
  type FieldOption,
  type FieldType,
  type FieldValue,
  type CreateField,
  type UpdateField,
} from "@polka/contracts";
// Custom field rules (F-011), without infrastructure.
export type Definition = { type: FieldType; options: readonly FieldOption[] };
const invalid = (message: string) => new DomainError("validation_error", 400, message);
const conflict = (message: string) => new DomainError("conflict", 409, message);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK = /^https?:\/\/[^\s\p{Cc}\p{Cs}]+$/iu;
export const choiceField = (type: FieldType) =>
  type === "select" || type === "multiselect" || type === "sprint";
// A calendar day between 2000 and 2199 that exists (no 31 February).
function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "2000-01-01" || value > "2199-12-31") return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}
// A new choice must be an active option; an option archived after it was chosen may stay chosen.
function choose(field: Definition, chosen: readonly string[], kept: readonly unknown[]) {
  for (const id of chosen) {
    const option = field.options.find((o) => o.id === id);
    if (!option) throw invalid("Такого варианта нет в поле");
    if (option.archived && !kept.includes(id)) throw conflict("Вариант в архиве: выберите другой");
  }
}
// The value to store for a wire value, checked against the type of the field. `current` is the value
// stored now. Who may be chosen in a person field is checked by the caller against the project.
export function fieldValue(field: Definition, value: FieldValue, current?: unknown): FieldValue {
  switch (field.type) {
    case "text": {
      const text = typeof value === "string" ? value.trim() : "";
      if (!text || text.length > 1000 || /[\p{Cc}\p{Cs}]/u.test(text))
        throw invalid("Текст: от 1 до 1000 символов без переносов и управляющих символов");
      return text;
    }
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e15)
        throw invalid("Число: не больше 10¹⁵ по модулю");
      return value;
    case "date":
      if (typeof value !== "string" || !isDay(value)) throw invalid("Дата: день с 2000 по 2199 год");
      return value;
    case "checkbox":
      if (typeof value !== "boolean") throw invalid("Флажок: да или нет");
      return value;
    case "url":
      if (typeof value !== "string" || value.length > 2000 || !LINK.test(value) || !URL.canParse(value))
        throw invalid("Ссылка: адрес http или https без пробелов");
      return value;
    case "person":
      if (typeof value !== "string" || !UUID.test(value)) throw invalid("Человек: участник проекта");
      return value;
    case "sprint":
    case "select":
      if (typeof value !== "string") throw invalid("Список: один вариант");
      choose(field, [value], [current]);
      return value;
    case "multiselect":
      if (
        !Array.isArray(value) ||
        !value.length ||
        value.length > MAX_CHOICES ||
        new Set(value).size !== value.length
      )
        throw invalid("Несколько вариантов: от 1 до 20 разных");
      choose(field, value, Array.isArray(current) ? current : []);
      return value;
  }
}
// People newly chosen by this value: they must be managers or members who can read the project.
export function newPeople(field: Definition, value: FieldValue | null, current?: unknown): string[] {
  return field.type === "person" && typeof value === "string" && value !== current ? [value] : [];
}
type WantedOption = NonNullable<UpdateField["payload"]["options"]>[number];
// Options of a new field get IDs of their own.
export function firstOptions(
  type: FieldType,
  wanted: CreateField["payload"]["options"],
  newId: () => string,
): FieldOption[] {
  if (wanted?.length && !choiceField(type)) throw invalid("Варианты бывают только у списков");
  const options = (wanted ?? []).map((o) => ({
    id: newId(),
    label: o.label,
    color: o.color,
    archived: false,
    ...(o.startDate ? { startDate: o.startDate } : {}),
    ...(o.endDate ? { endDate: o.endDate } : {}),
  }));
  checkSprintIntervals(type, options);
  return options;
}
// The wanted list replaces the options: every existing option stays (archived, never removed) with its
// ID, so values that chose it keep their meaning. An option listed without `archived` keeps its state.
export function nextOptions(
  type: FieldType,
  current: readonly FieldOption[],
  wanted: readonly WantedOption[],
  newId: () => string,
): FieldOption[] {
  if (!choiceField(type)) throw invalid("Варианты бывают только у списков");
  const listed = new Set(wanted.flatMap((o) => (o.id ? [o.id] : [])));
  if ([...listed].some((id) => !current.some((o) => o.id === id)))
    throw conflict("Вариант не найден: обновите поле и повторите");
  if (current.some((o) => !listed.has(o.id)))
    throw conflict("Варианты не удаляются: архивируйте ненужный вариант");
  const options = wanted.map((o) => ({
    id: o.id ?? newId(),
    label: o.label,
    color: o.color,
    archived: o.archived ?? current.find((c) => c.id === o.id)?.archived ?? false,
    ...((o.startDate ?? current.find((c) => c.id === o.id)?.startDate)
      ? { startDate: o.startDate ?? current.find((c) => c.id === o.id)?.startDate }
      : {}),
    ...((o.endDate ?? current.find((c) => c.id === o.id)?.endDate)
      ? { endDate: o.endDate ?? current.find((c) => c.id === o.id)?.endDate }
      : {}),
  }));
  checkSprintIntervals(type, options);
  return options;
}
function checkSprintIntervals(type: FieldType, options: readonly FieldOption[]) {
  if (type !== "sprint") return;
  for (const o of options)
    if (!o.startDate || !o.endDate || !isDay(o.startDate) || !isDay(o.endDate) || o.startDate > o.endDate)
      throw invalid("У спринта нужны даты начала и окончания, начало не позже окончания");
}
// Limits of a project's schema after a change: active fields and all fields, archived included.
export function assertFieldLimits(active: number, total: number) {
  if (active > MAX_ACTIVE_FIELDS) throw conflict(`В проекте может быть не больше ${MAX_ACTIVE_FIELDS} полей`);
  if (total > MAX_FIELDS)
    throw conflict(`Вместе с архивом в проекте может быть не больше ${MAX_FIELDS} полей`);
}
