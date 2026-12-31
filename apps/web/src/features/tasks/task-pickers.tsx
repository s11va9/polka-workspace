import { currentLanguage, tr } from "@polka/ui/locale";
import { useId, useRef, useState } from "react";
import { Check, ChevronDown, Minus, Search, UserRound, UsersRound } from "lucide-react";
import { MAX_ASSIGNEES, type Task } from "@polka/contracts";
import {
  Popover,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@polka/ui/shadcn";
import { PickerPopup, usePickerPortal } from "./task-pickers-popup.js";
import "./task-pickers.css";
import "./task-create.css";

export { TaskDateField } from "./task-date-field.js";

type Priority = Task["priority"];
export const priorityLabels: Record<Priority, string> = {
  get none() {
    return tr("Без приоритета");
  },
  get low() {
    return tr("Низкий");
  },
  get medium() {
    return tr("Средний");
  },
  get high() {
    return tr("Высокий");
  },
};
const priorityOrder: Priority[] = ["high", "medium", "low", "none"];
export function PriorityMark({ value }: { value: Priority }) {
  return (
    <span aria-hidden="true" className="task-priority-mark" data-priority={value}>
      {value === "none" ? (
        <Minus size={14} />
      ) : (
        [1, 2, 3].map((level) => (
          <i key={level} data-active={level <= { high: 3, medium: 2, low: 1 }[value]} />
        ))
      )}
    </span>
  );
}
export function PriorityOptions({
  value,
  onChange,
}: {
  value: Priority;
  onChange: (value: Priority) => void;
}) {
  return (
    <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as Priority)}>
      {priorityOrder.map((priority) => (
        <DropdownMenuRadioItem key={priority} value={priority} closeOnClick>
          <PriorityMark value={priority} />
          {priorityLabels[priority]}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}
export function InlinePriorityPicker({
  value,
  onChange,
  disabled,
}: {
  value: Priority;
  onChange: (value: Priority) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="task-priority-list" disabled={disabled}>
      <legend className="sr-only">{tr("Приоритет задачи")}</legend>
      {priorityOrder.map((priority) => (
        <label key={priority}>
          <input
            type="radio"
            name={name}
            value={priority}
            checked={value === priority}
            onChange={() => onChange(priority)}
          />
          <PriorityMark value={priority} />
          <span>{priorityLabels[priority]}</span>
          <span aria-hidden="true" className="task-priority-choice">
            {priority === value && <Check size={14} />}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
export function PriorityPicker({
  value,
  onChange,
  disabled,
  label = tr("Приоритет"),
  compact = false,
}: {
  compact?: boolean;
  value: Priority;
  onChange: (value: Priority) => void;
  disabled?: boolean;
  label?: string;
}) {
  const { portal, attach } = usePickerPortal();
  const id = useId();
  return (
    <div className="task-property-picker" ref={attach}>
      <span className="task-property-label" id={id}>
        {label}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              aria-labelledby={id}
              aria-describedby={`${id}-value`}
              className="task-picker-trigger"
              disabled={disabled}
            />
          }
          disabled={disabled}
        >
          <span className="task-priority-sticker" id={`${id}-value`} data-priority={value}>
            <PriorityMark value={value} />
            {compact && value === "none" ? tr("Нет") : priorityLabels[value]}
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent container={portal} className="task-priority-menu task-priority-field-menu">
          <PriorityOptions value={value} onChange={onChange} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

type Person = { id: string; name: string; inactive?: boolean };
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => [...part][0])
    .join("")
    .toLocaleUpperCase(currentLanguage());
}
function searchText(value: string) {
  return value.toLocaleLowerCase(currentLanguage()).replaceAll("ё", "е").trim();
}
export function AssigneePicker({
  people,
  value,
  onChange,
  disabled,
  label = tr("Исполнители"),
  inline = false,
}: {
  people: Person[];
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  label?: string;
  inline?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const { portal, attach } = usePickerPortal();
  const search = useRef<HTMLInputElement>(null);
  const id = useId();
  const missing = value
    .filter((id) => !people.some((person) => person.id === id))
    .map((id) => ({ id, name: tr("Недоступный участник"), inactive: true }));
  const candidates = [...missing, ...people];
  const selected = value.map((id) => candidates.find((person) => person.id === id)!);
  const words = searchText(query).split(/\s+/u);
  const options = candidates.filter(
    (person) =>
      (!person.inactive || value.includes(person.id)) &&
      words.every((word) => searchText(person.name).includes(word)),
  );
  const optionsPanel = (
    <section aria-label={label} className="task-person-options">
      <div className="task-person-search">
        <Search size={16} aria-hidden="true" />
        <input
          ref={search}
          aria-label={tr("Поиск исполнителей")}
          type="search"
          placeholder={tr("Найти по имени")}
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="task-person-list">
        {options.map((person) => {
          const checked = value.includes(person.id);
          return (
            <label key={person.id} className="task-person-option" data-checked={checked}>
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled || (!checked && (person.inactive || value.length >= MAX_ASSIGNEES))}
                onChange={() =>
                  onChange(checked ? value.filter((id) => id !== person.id) : [...value, person.id])
                }
              />
              <span aria-hidden="true" className="task-person-avatar">
                {initials(person.name)}
              </span>
              <span className="task-person-name">
                {person.name}
                {person.inactive && <small>{tr("Больше не в проекте")}</small>}
              </span>
              <span aria-hidden="true" className="task-person-check">
                {checked && <Check size={13} />}
              </span>
            </label>
          );
        })}
        {!options.length && (
          <p className="task-picker-empty" role="status">
            {query.trim() ? tr("Совпадений нет") : tr("Нет доступных участников")}
          </p>
        )}
      </div>
      <div className="task-person-footer">
        <span role="status">
          <UsersRound size={14} aria-hidden="true" />
          {value.length} {tr("из")} {MAX_ASSIGNEES}
        </span>
        {!inline && (
          <button type="button" onClick={() => setExpanded(false)}>
            {tr("Готово")}
          </button>
        )}
      </div>
    </section>
  );
  return (
    <div className="task-property-picker task-person-picker" ref={attach}>
      <span className="task-property-label" id={`${id}-label`}>
        {label}
      </span>
      {inline ? (
        optionsPanel
      ) : (
        <Popover.Root
          open={expanded && !disabled}
          onOpenChange={(next) => {
            if (next) setQuery("");
            setExpanded(next);
          }}
        >
          <Popover.Trigger
            type="button"
            disabled={disabled}
            className="task-picker-trigger"
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-value`}
          >
            {selected[0] ? (
              <span aria-hidden="true" className="task-person-avatar">
                {initials(selected[0].name)}
              </span>
            ) : (
              <UserRound aria-hidden="true" size={16} />
            )}
            <span className="task-person-current" id={`${id}-value`}>
              {selected[0]?.name ?? (value.length ? tr("Выбрано: {0}", value.length) : tr("Не назначены"))}
            </span>
            {selected.length > 1 && (
              <span className="task-person-more" aria-label={tr("Ещё {0}", selected.length - 1)}>
                +{selected.length - 1}
              </span>
            )}
            <ChevronDown aria-hidden="true" size={15} />
          </Popover.Trigger>
          <PickerPopup
            portal={portal}
            label={label}
            initialFocus={(interaction) => (interaction === "touch" ? false : search.current)}
          >
            {optionsPanel}
          </PickerPopup>
        </Popover.Root>
      )}
    </div>
  );
}
