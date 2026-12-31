import { tr } from "@polka/ui/locale";
import {
  useId,
  useState,
  type ReactNode,
  type ComponentPropsWithoutRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useQuery } from "@tanstack/react-query";
import type { Project, QuerySpec, QueryPredicate, ViewLayout } from "@polka/contracts";
import { ArrowDownUp, ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { ShadcnButton as Button, ShadcnInput as Input } from "@polka/ui/shadcn";
import { client } from "../../../api.js";
import { useFields } from "../../tasks/fields.js";
import { QueryDeadline } from "./deadline.js";
import "./toolbar.css";
export const defaultQuery: QuerySpec = { all: [], any: [], sort: { field: "rank", direction: "asc" } };
export const defaultLayout: ViewLayout = {
  mode: "table",
  columns: [
    { key: "title", width: 320, hidden: false },
    { key: "status", width: 150, hidden: false },
    { key: "priority", width: 130, hidden: false },
    { key: "assignees", width: 190, hidden: false },
    { key: "dueDate", width: 150, hidden: false },
    { key: "structure", width: 140, hidden: false },
    { key: "type", width: 130, hidden: true },
  ],
};
export function QuerySelect({
  icon,
  active,
  ...props
}: ComponentPropsWithoutRef<"select"> & { icon?: ReactNode; active?: boolean }) {
  return (
    <span className="query-select-wrap" data-active={active || undefined}>
      {icon}
      <select {...props} />
    </span>
  );
}

export function QueryToolbar({
  project,
  spec,
  setSpec,
  children,
  actions,
}: {
  project: Project;
  actions?: ReactNode;
  children?: ReactNode;
  spec: QuerySpec;
  setSpec: Dispatch<SetStateAction<QuerySpec>>;
}) {
  const controlsId = useId();
  const [fieldsExpanded, setFieldsExpanded] = useState(false);
  const members = useQuery({ queryKey: ["members", project.id], queryFn: () => client.members(project.id) });
  const fields = useFields(project.id);
  const scalar = (field: string) => spec.all.find((p) => p.kind === "choice" && p.field === field);
  const chosen = (field: string) => {
    const p = scalar(field);
    return p?.kind === "choice" ? (p.values[0] ?? "") : "";
  };
  const due = spec.all.find(
    (p) => p.kind === "date" && p.field === "dueDate" && (p.op === "onOrBefore" || p.op === "empty"),
  );
  const text = spec.all.find((p) => p.kind === "text" && (p.field === "titleOrKey" || p.field === "title"));
  const replace = (field: string, p?: QueryPredicate) => {
    setSpec((s) => ({
      ...s,
      all: [...s.all.filter((x) => !("field" in x && x.field === field)), ...(p ? [p] : [])],
    }));
  };
  const choice = (field: "status" | "priority" | "assigneeId" | "type", value: string) =>
    replace(field, value ? { kind: "choice", field, op: "in", values: [value] } : undefined);
  const sort =
    spec.sort.field === "customNumber"
      ? `customNumber:${spec.sort.direction}:${spec.sort.fieldId}`
      : spec.sort.field + ":" + spec.sort.direction;
  const noAssignee = spec.all.some(
    (item) => item.kind === "choice" && item.field === "assigneeId" && item.op === "empty",
  );
  const parents =
    chosen("parentId") === "" &&
    spec.all.some((p) => p.kind === "choice" && p.field === "parentId" && p.op === "empty");
  const customFields = (fields.data ?? [])
    .filter((f) => !f.archived && ["text", "number", "checkbox", "select", "sprint"].includes(f.type))
    .map((field) => ({
      field,
      current: spec.all.find((p) => (p.kind === "custom" || p.kind === "sprint") && p.fieldId === field.id),
    }));
  const visibleFields = fieldsExpanded ? customFields : customFields.filter(({ current }) => current);

  return (
    <div className="task-filter-bar" role="group" aria-label={tr("Фильтры и поиск задач")}>
      <div className="query-line">
        <label className="query-search-field">
          <Search size={16} aria-hidden="true" />
          <Input
            aria-label={tr("Поиск задач проекта")}
            placeholder={tr("Название или №")}
            title={tr("Поиск по названию или номеру задачи")}
            value={text?.kind === "text" ? text.value : ""}
            onChange={(e) =>
              replace(
                text?.kind === "text" ? text.field : "titleOrKey",
                e.target.value.trim()
                  ? { kind: "text", field: "titleOrKey", op: "contains", value: e.target.value }
                  : undefined,
              )
            }
          />
        </label>
        <div className="query-control-group">
          <div className="query-primary">
            <QuerySelect
              aria-label={tr("Фильтр по статусу")}
              active={Boolean(chosen("status"))}
              value={chosen("status")}
              onChange={(e) => choice("status", e.target.value)}
            >
              <option value="">{tr("Статус")}</option>
              <option value="todo">{tr("Открытые")}</option>
              <option value="doing">{tr("В работе")}</option>
              <option value="done">{tr("Готовые")}</option>
            </QuerySelect>
            <QuerySelect
              aria-label={tr("Фильтр по исполнителю")}
              active={Boolean(scalar("assigneeId"))}
              value={noAssignee ? "unassigned" : chosen("assigneeId")}
              onChange={(e) =>
                e.target.value === "unassigned"
                  ? replace("assigneeId", { kind: "choice", field: "assigneeId", op: "empty", values: [] })
                  : choice("assigneeId", e.target.value)
              }
            >
              <option value="">{tr("Исполнитель")}</option>
              <option value="unassigned">{tr("Без исполнителя")}</option>
              {members.data
                ?.filter((p) => p.role !== "guest" && p.active)
                .map((p) => (
                  <option key={p.userId} value={p.userId}>
                    {p.name}
                  </option>
                ))}
            </QuerySelect>
            <QuerySelect
              aria-label={tr("Фильтр по приоритету")}
              active={Boolean(chosen("priority"))}
              value={chosen("priority")}
              onChange={(e) => choice("priority", e.target.value)}
            >
              <option value="">{tr("Приоритет")}</option>
              <option value="high">{tr("Высокий")}</option>
              <option value="medium">{tr("Средний")}</option>
              <option value="low">{tr("Низкий")}</option>
              <option value="none">{tr("Без приоритета")}</option>
            </QuerySelect>
            <QueryDeadline
              empty={due?.kind === "date" && due.op === "empty"}
              onEmpty={() => replace("dueDate", { kind: "date", field: "dueDate", op: "empty", value: null })}
              value={due?.kind === "date" ? (due.value ?? null) : null}
              onChange={(value) =>
                replace(
                  "dueDate",
                  value ? { kind: "date", field: "dueDate", op: "onOrBefore", value } : undefined,
                )
              }
            />
          </div>
          <div className="query-secondary">
            <QuerySelect
              aria-label={tr("Фильтр по типу")}
              active={Boolean(chosen("type"))}
              value={chosen("type")}
              onChange={(e) => choice("type", e.target.value)}
            >
              <option value="">{tr("Тип")}</option>
              <option value="task">{tr("Задача")}</option>
              <option value="bug">{tr("Ошибка")}</option>
              <option value="feature">{tr("Улучшение")}</option>
            </QuerySelect>
            <label className="query-parents" data-active={parents || undefined}>
              <input
                type="checkbox"
                aria-label={tr("Только родительские задачи")}
                checked={parents}
                onChange={(e) =>
                  replace(
                    "parentId",
                    e.target.checked
                      ? { kind: "choice", field: "parentId", op: "empty", values: [] }
                      : undefined,
                  )
                }
              />
              <span>{tr("Верхний уровень")}</span>
            </label>
            {customFields.length > 0 && (
              <Button
                className="query-fields-toggle"
                type="button"
                variant="ghost"
                aria-expanded={fieldsExpanded}
                aria-controls={controlsId}
                onClick={() => setFieldsExpanded((open) => !open)}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                {tr("Поля")}
                <ChevronDown size={13} aria-hidden="true" />
              </Button>
            )}
            <QuerySelect
              className="query-sort-select"
              aria-label={tr("Сортировка задач")}
              icon={<ArrowDownUp size={14} aria-hidden="true" />}
              active={sort !== "rank:asc"}
              value={sort}
              onChange={(e) => {
                const [field, direction, fieldId] = e.target.value.split(":");
                const dir = direction === "desc" ? "desc" : "asc";
                setSpec((s) => ({
                  ...s,
                  sort:
                    field === "customNumber" && fieldId
                      ? { field: "customNumber", fieldId, direction: dir }
                      : {
                          field: field as Exclude<QuerySpec["sort"]["field"], "customNumber">,
                          direction: dir,
                        },
                }));
              }}
            >
              <option value="rank:asc">{tr("Порядок доски")}</option>
              <option value="dueDate:asc">{tr("По сроку")}</option>
              <option value="priority:desc">{tr("Сначала важные")}</option>
              <option value="updatedAt:desc">{tr("Недавно изменённые")}</option>
              <option value="createdAt:desc">{tr("Недавно созданные")}</option>
              <option value="title:asc">{tr("По названию")}</option>
              {customFields
                .filter(({ field }) => field.type === "number")
                .map(({ field }) => (
                  <optgroup key={field.id} label={field.name}>
                    <option value={`customNumber:desc:${field.id}`}>
                      {field.name} {tr("· по убыванию")}
                    </option>
                    <option value={`customNumber:asc:${field.id}`}>
                      {field.name} {tr("· по возрастанию")}
                    </option>
                  </optgroup>
                ))}
            </QuerySelect>
          </div>
        </div>
        <div className="query-actions">
          <Button
            className="query-reset"
            type="button"
            variant="ghost"
            disabled={!spec.all.length && !spec.any.length && sort === "rank:asc"}
            aria-label={tr("Сбросить фильтры")}
            title={tr("Сбросить фильтры")}
            onClick={() => setSpec(defaultQuery)}
          >
            <X size={16} aria-hidden="true" />
          </Button>
          {actions}
        </div>
      </div>
      <div className="query-custom-fields" id={controlsId} hidden={!visibleFields.length}>
        {visibleFields.map(({ field: f, current }) => {
          const value =
            current?.kind === "sprint" ? "__current__" : current?.kind === "custom" ? current.value : null;
          return (
            <label className="query-field" key={f.id}>
              <span title={f.name}>{f.name}</span>
              {f.type === "select" || f.type === "sprint" || f.type === "checkbox" ? (
                <QuerySelect
                  active={Boolean(current)}
                  aria-label={tr("Фильтр {0}", f.name)}
                  value={String(value ?? "")}
                  onChange={(e) =>
                    setSpec((s) => ({
                      ...s,
                      all: [
                        ...s.all.filter(
                          (p) => (p.kind !== "custom" && p.kind !== "sprint") || p.fieldId !== f.id,
                        ),
                        ...(e.target.value === "__current__"
                          ? [
                              {
                                kind: "sprint" as const,
                                fieldId: f.id,
                                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                              },
                            ]
                          : e.target.value
                            ? [
                                {
                                  kind: "custom" as const,
                                  fieldId: f.id,
                                  op: "eq" as const,
                                  value: f.type === "checkbox" ? e.target.value === "true" : e.target.value,
                                },
                              ]
                            : []),
                      ],
                    }))
                  }
                >
                  <option value="">{tr("Все")}</option>
                  {f.type === "checkbox" && (
                    <>
                      <option value="true">{tr("Да")}</option>
                      <option value="false">{tr("Нет")}</option>
                    </>
                  )}
                  {f.type === "sprint" && <option value="__current__">{tr("Текущий спринт")}</option>}
                  {f.options
                    .filter((o) => !o.archived)
                    .map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                </QuerySelect>
              ) : (
                <Input
                  aria-label={tr("Фильтр {0}", f.name)}
                  type={f.type === "number" ? "number" : "text"}
                  placeholder={tr("Значение")}
                  value={String(value ?? "")}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setSpec((s) => ({
                      ...s,
                      all: [
                        ...s.all.filter((p) => p.kind !== "custom" || p.fieldId !== f.id),
                        ...(raw
                          ? [
                              {
                                kind: "custom" as const,
                                fieldId: f.id,
                                op: f.type === "text" ? ("contains" as const) : ("eq" as const),
                                value: f.type === "number" ? Number(raw) : raw,
                              },
                            ]
                          : []),
                      ],
                    }));
                  }}
                />
              )}
            </label>
          );
        })}
      </div>
      {children && <div className="query-view-controls">{children}</div>}
    </div>
  );
}
