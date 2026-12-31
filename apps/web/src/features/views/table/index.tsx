import { tr } from "@polka/ui/locale";
import { BoardJump } from "../board/jump.js";
import { formatCount, formatSeconds } from "../../shared/format.js";
import { useRef, useState, type Dispatch, type SetStateAction, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import type {
  Project,
  Task,
  QueryTask,
  QuerySpec,
  ViewLayout,
  FieldDefinition,
  FieldValue,
} from "@polka/contracts";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ListChecks,
  ListTree,
  Settings2,
  Table2,
  List,
  Check,
} from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import { useFields } from "../../tasks/fields.js";
import { AssigneePicker, PriorityPicker, TaskDateField } from "../../tasks/task-pickers.js";
import { Checklist, TaskTree, type StructureDrafts } from "../../tasks/structure.js";
import { useBoardRefresh } from "../board/management.js";
import { MAX_SELECTION, updateSelection } from "./selection.js";
const labels: Record<string, string> = {
  get title() {
    return tr("Задача");
  },
  get status() {
    return tr("Статус");
  },
  get priority() {
    return tr("Приоритет");
  },
  get assignees() {
    return tr("Исполнители");
  },
  get dueDate() {
    return tr("Срок");
  },
  get structure() {
    return tr("Подзадачи");
  },
  get estimate() {
    return tr("Оценка");
  },
  get type() {
    return tr("Тип");
  },
};
const statusNames = {
  get todo() {
    return tr("К выполнению");
  },
  get doing() {
    return tr("В работе");
  },
  get done() {
    return tr("Готово");
  },
};
type Patch = Parameters<typeof client.updateTask>[1]["payload"];
type Edit = { id: string; input: Parameters<typeof client.updateTask>[1]; inputKey?: string };
type CellDraft = { value: string; version: number; rejected?: boolean; typingDate?: boolean };
export type TableDraft = {
  edit?: Edit | undefined;
  bulk?: Parameters<typeof client.bulkTasks>[1] | undefined;
  inputs?: Record<string, CellDraft | undefined> | undefined;
};
function InlineCell({
  label,
  value,
  version,
  disabled,
  type = "text",
  children,
  onCommit,
  draft,
  onDraft,
}: {
  label: string;
  value: string;
  version: number;
  disabled: boolean;
  type?: string;
  children?: ReactNode;
  onCommit: (value: string, version: number) => void;
  draft: CellDraft | undefined;
  onDraft: (value: CellDraft | undefined) => void;
}) {
  const conflict = draft && draft.version !== version;
  const discard = () => onDraft(undefined);
  const commit = (text: string) => {
    if (disabled) return;
    if (text === value) return discard();
    const baseVersion = draft?.version ?? version;
    onDraft({ value: text, version: baseVersion });
    if (!conflict) onCommit(text, baseVersion);
  };
  if (!draft && type !== "date")
    return (
      <button
        className="table-inline"
        aria-label={label}
        disabled={disabled}
        onClick={() => onDraft({ value, version })}
      >
        {children ?? (value || "—")}
      </button>
    );
  return (
    <div className="table-cell-editor">
      {type === "date" ? (
        <TaskDateField
          label={label}
          value={value || null}
          disabled={disabled}
          initialDraft={draft?.value}
          commitOnBlur
          onDraftChange={(text) =>
            onDraft(
              text === null
                ? undefined
                : { value: text, version: draft?.version ?? version, typingDate: true },
            )
          }
          onChange={(iso) => commit(iso ?? "")}
        />
      ) : (
        <Input
          autoFocus
          type={type}
          aria-label={label}
          value={draft!.value}
          disabled={disabled}
          onChange={(event) => onDraft({ value: event.target.value, version: draft!.version })}
          onBlur={() => {
            if (!conflict && !draft?.rejected) commit(draft!.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              discard();
            }
          }}
        />
      )}
      {draft && !disabled && (conflict || draft.rejected) && (
        <div className="table-cell-review">
          <span>
            {tr("На сервере ·")} {value || tr("Пусто")}
          </span>
          <Button size="sm" disabled={draft.typingDate} onClick={() => onCommit(draft.value, version)}>
            {tr("Применить мой ввод")}
          </Button>
          <Button variant="ghost" size="sm" onClick={discard}>
            {tr("Отменить ввод")}
          </Button>
        </div>
      )}
    </div>
  );
}
export function TaskTable({
  project,
  boardId,
  spec,
  layout,
  setLayout,
  onOpen,
  structureDrafts,
  setStructureDrafts,
  draft,
  onDraftChange,
}: {
  draft: TableDraft;
  onDraftChange: (update: (current: TableDraft) => TableDraft) => void;
  project: Project;
  boardId: string;
  spec: QuerySpec;
  layout: ViewLayout;
  setLayout: Dispatch<SetStateAction<ViewLayout>>;
  onOpen: (ref: string) => void;
  structureDrafts: StructureDrafts;
  setStructureDrafts: Dispatch<SetStateAction<StructureDrafts>>;
}) {
  const host = useRef<HTMLDivElement>(null),
    refresh = useBoardRefresh(),
    fields = useFields(project.id);
  const members = useQuery({ queryKey: ["members", project.id], queryFn: () => client.members(project.id) });
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]),
    [settings, setSettings] = useState(false),
    [selected, setSelected] = useState<Map<string, QueryTask>>(new Map()),
    [expanded, setExpanded] = useState<Record<string, "children" | "checklist" | undefined>>({}),
    [error, setError] = useState("");
  const [bulkField, setBulkField] = useState<"status" | "priority" | "dueDate" | "assigneeIds">("status"),
    [bulkValue, setBulkValue] = useState("todo"),
    [bulkAssignees, setBulkAssignees] = useState<string[]>([]),
    [validDate, setValidDate] = useState(true);
  const people = (members.data ?? [])
    .filter((member) => member.active && member.role !== "guest")
    .map((member) => ({ id: member.userId, name: member.name }));
  const held = draft.edit,
    heldBulk = draft.bulk;
  const setHeld = (edit: Edit | undefined) => onDraftChange((current) => ({ ...current, edit }));
  const setHeldBulk = (bulk: Parameters<typeof client.bulkTasks>[1] | undefined) =>
    onDraftChange((current) => ({ ...current, bulk }));
  const inputProps = (id: string, key: string) => ({
    draft: draft.inputs?.[id + ":" + key],
    onDraft: (value: CellDraft | undefined) =>
      onDraftChange((current) => {
        const inputs = { ...current.inputs };
        if (value) inputs[id + ":" + key] = value;
        else delete inputs[id + ":" + key];
        return { ...current, inputs };
      }),
  });
  const [report, setReport] = useState<
    { taskId: string; title: string; ok: boolean; message?: string | undefined }[]
  >([]);
  const cursor = cursors.at(-1);
  const q = useQuery({
    queryKey: ["task-query", project.id, boardId, "table", spec, cursor],
    refetchInterval: [...spec.all, ...spec.any].some((p) => p.kind === "sprint") ? 60000 : false,
    queryFn: () =>
      client.queryTasks(project.id, { boardId, spec, includeEstimates: true, ...(cursor ? { cursor } : {}) }),
  });
  const edit = useMutation({
    mutationFn: (sent: Edit) => client.updateTask(sent.id, sent.input),
    onSuccess: (_task, sent) => {
      onDraftChange((current) => {
        if (current.edit?.input.commandId !== sent.input.commandId) return current;
        const inputs = { ...current.inputs };
        if (sent.inputKey) delete inputs[sent.inputKey];
        return { ...current, inputs, edit: undefined };
      });
      setError("");
      refresh();
    },
    onError: (e, sent) => {
      setError(explain(e, tr("Изменение не подтверждено. Повторите его.")));
      if (e instanceof ApiError && e.status < 500) {
        onDraftChange((current) => {
          if (current.edit?.input.commandId !== sent.input.commandId) return current;
          const inputs = { ...current.inputs };
          if (sent.inputKey && inputs[sent.inputKey])
            inputs[sent.inputKey] = { ...inputs[sent.inputKey]!, rejected: true };
          return { ...current, inputs, edit: undefined };
        });
        refresh();
      }
    },
  });
  const bulk = useMutation({
    mutationFn: (cmd: Parameters<typeof client.bulkTasks>[1]) => client.bulkTasks(project.id, cmd),
    onSuccess: (r) => {
      setReport(
        r.results.map((result) => ({ ...result, title: selected.get(result.taskId)?.title ?? tr("Задача") })),
      );
      setHeldBulk(undefined);
      setError("");
      setSelected((s) => new Map([...s].filter(([id]) => !r.results.some((r) => r.taskId === id && r.ok))));
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Результат не подтверждён. Повторите тот же пакет.")));
      if (e instanceof ApiError && e.status < 500) {
        setHeldBulk(undefined);
        refresh();
      }
    },
  });
  const busy = !!held || !!heldBulk,
    canEdit = project.capabilities.includes("edit_fields") && !project.archived,
    canChange = project.capabilities.includes("change_status") && !project.archived;
  const save = (t: Task, patch: Patch, version = t.version, key?: string) => {
    if (busy) return;
    const sent = {
      id: t.id,
      ...(key ? { inputKey: t.id + ":" + key } : {}),
      input: { commandId: crypto.randomUUID(), expectedVersion: version, payload: patch },
    };
    setHeld(sent);
    edit.mutate(sent);
  };
  const columns = [
    ...layout.columns,
    ...(!layout.columns.some((c) => c.key === "estimate")
      ? [{ key: "estimate", width: 134, hidden: false }]
      : []),
    ...(fields.data ?? [])
      .filter((f) => !f.archived && !layout.columns.some((c) => c.key === "field:" + f.id))
      .map((f) => ({ key: "field:" + f.id, width: 180, hidden: true })),
  ];
  const visible = columns.filter((c) => !c.hidden),
    title = (key: string) =>
      labels[key] ?? fields.data?.find((f) => "field:" + f.id === key)?.name ?? tr("Поле");
  const changeCol = (key: string, patch: { width?: number; hidden?: boolean }) =>
    setLayout((l) => ({ ...l, columns: columns.map((c) => (c.key === key ? { ...c, ...patch } : c)) }));
  const moveCol = (key: string, delta: number) => {
    const next = [...columns],
      i = next.findIndex((c) => c.key === key),
      j = i + delta;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j]!, next[i]!];
    setLayout((l) => ({ ...l, columns: next }));
  };
  const select = (tasks: QueryTask[], checked: boolean) =>
    setSelected((current) => updateSelection(current, tasks, checked));
  const toggle = (t: Task, kind: "children" | "checklist") =>
    setExpanded((s) => ({ ...s, [t.id]: s[t.id] === kind ? undefined : kind }));
  const customCell = (t: QueryTask, f: FieldDefinition) => {
    const stored = t.fields.find((v) => v.fieldId === f.id),
      v = stored?.value,
      disabled = !canEdit || busy;
    const set = (value: FieldValue | null, version = t.version) =>
      save(t, { fields: { [f.id]: value } }, version, "field:" + f.id);
    if (f.type === "checkbox")
      return (
        <input
          type="checkbox"
          aria-label={tr("{0} задачи {1}", f.name, t.title)}
          checked={v === true}
          disabled={disabled}
          onChange={(e) => set(e.target.checked)}
        />
      );
    if (["select", "sprint", "person", "multiselect"].includes(f.type))
      return (
        <select
          multiple={f.type === "multiselect"}
          aria-label={tr("{0} задачи {1}", f.name, t.title)}
          disabled={disabled}
          value={f.type === "multiselect" ? (Array.isArray(v) ? v : []) : String(v ?? "")}
          onChange={(e) =>
            set(
              f.type === "multiselect"
                ? e.target.selectedOptions.length
                  ? Array.from(e.target.selectedOptions).map((o) => o.value)
                  : null
                : e.target.value || null,
            )
          }
        >
          {f.type !== "multiselect" && <option value="">—</option>}
          {f.type === "person"
            ? members.data
                ?.filter((m) => m.active && m.role !== "guest")
                .map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))
            : f.options.map((o) => (
                <option key={o.id} value={o.id} disabled={o.archived}>
                  {o.label}
                  {o.archived ? tr(" (архив)") : ""}
                </option>
              ))}
        </select>
      );
    return (
      <InlineCell
        label={tr("{0} задачи {1}", f.name, t.title)}
        {...inputProps(t.id, "field:" + f.id)}
        value={String(v ?? "")}
        version={t.version}
        disabled={disabled}
        type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
        onCommit={(raw, version) => set(raw ? (f.type === "number" ? Number(raw) : raw) : null, version)}
      />
    );
  };
  const cell = (t: QueryTask, key: string) => {
    if (key.startsWith("field:")) {
      const f = fields.data?.find((f) => "field:" + f.id === key && !f.archived);
      return f ? customCell(t, f) : "—";
    }
    switch (key) {
      case "estimate":
        return t.estimateSeconds == null ? tr("Без оценки") : formatSeconds(t.estimateSeconds);
      case "title":
        return (
          <div className="table-title">
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("Открыть задачу: {0}", t.title)}
              onClick={() => onOpen(t.key)}
            >
              {t.status === "done" ? <CheckCircle2 size={16} /> : <ChevronRight size={16} />}
            </Button>
            <InlineCell
              label={tr("Название задачи {0}", t.title)}
              {...inputProps(t.id, "title")}
              value={t.title}
              version={t.version}
              disabled={!canEdit || busy}
              onCommit={(value, version) => save(t, { title: value }, version, "title")}
            />
            <BoardJump task={t} />
          </div>
        );
      case "status":
        return (
          <select
            className={`table-status ${t.status}`}
            aria-label={tr("Статус задачи {0}", t.title)}
            value={t.status}
            disabled={!canChange || busy}
            onChange={(e) => save(t, { status: e.target.value as Task["status"] })}
          >
            {Object.entries(statusNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        );
      case "priority":
        return (
          <PriorityPicker
            compact
            label={tr("Приоритет задачи {0}", t.title)}
            value={t.priority}
            disabled={!canEdit || busy}
            onChange={(priority) => save(t, { priority })}
          />
        );
      case "dueDate":
        return (
          <InlineCell
            type="date"
            label={tr("Срок задачи {0}", t.title)}
            {...inputProps(t.id, "dueDate")}
            value={t.dueDate ?? ""}
            version={t.version}
            disabled={!canEdit || busy}
            onCommit={(value, version) => save(t, { dueDate: value || null }, version, "dueDate")}
          />
        );
      case "assignees":
        return (
          <AssigneePicker
            label={tr("Исполнители задачи {0}", t.title)}
            value={t.assignees.map((person) => person.id)}
            people={[
              ...people,
              ...t.assignees
                .filter((person) => !people.some((member) => member.id === person.id))
                .map((person) => ({ ...person, inactive: true })),
            ]}
            disabled={!canEdit || busy || !members.isSuccess}
            onChange={(assigneeIds) => save(t, { assigneeIds })}
          />
        );
      case "type":
        return (
          <select
            aria-label={tr("Тип задачи {0}", t.title)}
            value={t.type}
            disabled={!canEdit || busy}
            onChange={(e) => save(t, { type: e.target.value as Task["type"] })}
          >
            <option value="task">{tr("Задача")}</option>
            <option value="bug">{tr("Ошибка")}</option>
            <option value="feature">{tr("Улучшение")}</option>
          </select>
        );
      case "structure":
        return (
          <div className="table-progress">
            {!!t.subtaskProgress?.total && (
              <Button
                variant="ghost"
                aria-label={tr(
                  "Подзадачи {0}: {1}/{2}",
                  t.title,
                  t.subtaskProgress.done,
                  t.subtaskProgress.total,
                )}
                aria-expanded={expanded[t.id] === "children"}
                onClick={() => toggle(t, "children")}
              >
                <ListTree size={14} />
                {t.subtaskProgress.done}/{t.subtaskProgress.total}
                <ChevronDown size={12} />
              </Button>
            )}
            {!!t.checklistProgress?.total && (
              <Button
                variant="ghost"
                aria-label={tr(
                  "Чек-лист {0}: {1}/{2}",
                  t.title,
                  t.checklistProgress.done,
                  t.checklistProgress.total,
                )}
                aria-expanded={expanded[t.id] === "checklist"}
                onClick={() => toggle(t, "checklist")}
              >
                <ListChecks size={14} />
                {t.checklistProgress.done}/{t.checklistProgress.total}
              </Button>
            )}
          </div>
        );
      default:
        return "—";
    }
  };
  const sendBulk = () => {
    if (heldBulk) {
      bulk.mutate(heldBulk);
      return;
    }
    const payload: Patch =
      bulkField === "assigneeIds"
        ? { assigneeIds: bulkAssignees }
        : bulkField === "dueDate"
          ? { dueDate: bulkValue || null }
          : bulkField === "status"
            ? { status: bulkValue as Task["status"] }
            : { priority: bulkValue as Task["priority"] };
    const cmd = {
      rows: [...selected.values()].map((t) => ({
        taskId: t.id,
        commandId: crypto.randomUUID(),
        expectedVersion: t.version,
      })),
      payload,
    };
    setHeldBulk(cmd);
    bulk.mutate(cmd);
  };
  return (
    <section className="task-table-section" aria-label={tr("Таблица задач")} ref={host}>
      <div className="table-actions">
        <span>
          {q.data ? (
            <>
              {formatCount(q.data.total, "task")}
              {(q.data.nextCursor || cursors.length > 1) && tr(" · страница {0}", cursors.length)}
            </>
          ) : (
            tr("Загрузка…")
          )}
        </span>
        <Button
          variant="ghost"
          onClick={() => setLayout((l) => ({ ...l, mode: l.mode === "list" ? "table" : "list" }))}
        >
          {layout.mode === "list" ? <Table2 size={15} /> : <List size={15} />}{" "}
          {layout.mode === "list" ? tr("Таблица") : tr("Компактный список")}
        </Button>
        <Button
          variant="outline"
          aria-label={tr("Колонки таблицы")}
          title={tr("Колонки таблицы")}
          onClick={() => setSettings(true)}
        >
          <Settings2 size={14} />
          <span>{tr("Колонки таблицы")}</span>
        </Button>
      </div>
      {heldBulk && selected.size === 0 && (
        <Button disabled={bulk.isPending} onClick={() => bulk.mutate(heldBulk)}>
          {tr("Повторить незавершённый пакет (")}
          {heldBulk.rows.length})
        </Button>
      )}
      {selected.size > 0 && (
        <div className="table-bulk" aria-label={tr("Массовое изменение")}>
          <b>
            {tr("Выбрано")} {selected.size}
          </b>
          <select
            aria-label={tr("Поле массового изменения")}
            value={bulkField}
            disabled={busy}
            onChange={(e) => {
              const f = e.target.value as typeof bulkField;
              setBulkField(f);
              setBulkAssignees([]);
              setValidDate(true);
              setBulkValue(f === "status" ? "todo" : f === "priority" ? "none" : "");
            }}
          >
            <option value="status" disabled={!canChange}>
              {tr("Статус")}
            </option>
            <option value="priority" disabled={!canEdit}>
              {tr("Приоритет")}
            </option>
            <option value="dueDate" disabled={!canEdit}>
              {tr("Срок")}
            </option>
            <option value="assigneeIds" disabled={!canEdit}>
              {tr("Исполнитель")}
            </option>
          </select>
          {bulkField === "dueDate" ? (
            <TaskDateField
              label={tr("Значение массового изменения")}
              value={bulkValue || null}
              disabled={busy}
              onValidityChange={setValidDate}
              onChange={(iso) => setBulkValue(iso ?? "")}
            />
          ) : bulkField === "assigneeIds" ? (
            <AssigneePicker
              label={tr("Значение массового изменения")}
              value={bulkAssignees}
              disabled={busy || !members.isSuccess}
              people={people}
              onChange={setBulkAssignees}
            />
          ) : bulkField === "priority" ? (
            <PriorityPicker
              label={tr("Значение массового изменения")}
              value={bulkValue as Task["priority"]}
              disabled={busy}
              onChange={setBulkValue}
            />
          ) : (
            <select
              aria-label={tr("Значение массового изменения")}
              value={bulkValue}
              disabled={busy}
              onChange={(e) => setBulkValue(e.target.value)}
            >
              {Object.entries(statusNames).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          )}
          <Button
            disabled={
              bulk.isPending ||
              !!held ||
              (!heldBulk &&
                (!validDate ||
                  (bulkField === "assigneeIds" && !members.isSuccess) ||
                  (bulkField === "status" ? !canChange : !canEdit)))
            }
            onClick={sendBulk}
          >
            <Check size={14} />
            {heldBulk ? tr("Повторить пакет") : tr("Применить")}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setSelected(new Map())}>
            {tr("Снять выбор")}
          </Button>
        </div>
      )}
      {report.length > 0 && (
        <details className="table-bulk-result" open={report.some((r) => !r.ok)}>
          <summary>{tr("Изменено {0} из {1}", report.filter((r) => r.ok).length, report.length)}</summary>
          {report.map((r) => (
            <p key={r.taskId}>
              {r.title} · {r.ok ? tr("Сохранено") : r.message}
            </p>
          ))}
        </details>
      )}
      {error && (
        <p role="alert" className="shell-error">
          {error}
        </p>
      )}
      {held && !edit.isPending && (
        <Button onClick={() => edit.mutate(held)}>{tr("Повторить изменение")}</Button>
      )}
      {(edit.isPending || bulk.isPending) && <p role="status">{tr("Сохраняем…")}</p>}
      {q.isPending && <div className="shell-state shell-skeleton" />}
      {q.isError && (
        <p role="alert">
          {tr("Список изменился или недоступен.")}{" "}
          <Button
            onClick={() => {
              setCursors([undefined]);
              void q.refetch();
            }}
          >
            {tr("Обновить список")}
          </Button>
        </p>
      )}
      {q.data && !q.isError && (
        <div className={`task-table-scroll ${layout.mode === "list" ? "compact-list" : ""}`}>
          <table className="task-table">
            <thead>
              <tr>
                <th className="table-checkbox">
                  <input
                    type="checkbox"
                    aria-label={tr("Выбрать задачи страницы")}
                    checked={q.data.tasks.length > 0 && q.data.tasks.every((t) => selected.has(t.id))}
                    disabled={
                      busy ||
                      (!canEdit && !canChange) ||
                      (selected.size >= MAX_SELECTION && !q.data.tasks.every((task) => selected.has(task.id)))
                    }
                    onChange={(event) => select(q.data!.tasks, event.target.checked)}
                  />
                </th>
                {visible.map((c) => (
                  <th
                    key={c.key}
                    style={{
                      width: c.key === "title" ? `clamp(195px, ${c.width}px, 100cqw - 44px)` : c.width,
                    }}
                  >
                    {title(c.key)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data.tasks.map((t) => (
                <TableRow
                  key={t.id}
                  task={t}
                  selected={selected.has(t.id)}
                  onSelect={(task, checked) => select([task], checked)}
                  disabled={
                    busy ||
                    (!canEdit && !canChange) ||
                    (selected.size >= MAX_SELECTION && !selected.has(t.id))
                  }
                  visible={visible}
                  cell={cell}
                  expanded={expanded[t.id]}
                  project={project}
                  drafts={structureDrafts}
                  setDrafts={setStructureDrafts}
                  onOpen={onOpen}
                />
              ))}
              {!q.data.tasks.length && (
                <tr>
                  <td colSpan={visible.length + 1}>
                    <div className="shell-state">{tr("Нет задач по выбранным условиям.")}</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <div className="table-pagination">
        <Button
          variant="outline"
          disabled={cursors.length < 2 || busy}
          onClick={() => setCursors((c) => c.slice(0, -1))}
        >
          {tr("Назад")}
        </Button>
        <Button
          variant="outline"
          disabled={!q.data?.nextCursor || q.isFetching || q.isError || busy}
          onClick={() => setCursors((c) => [...c, q.data!.nextCursor!])}
        >
          {tr("Следующая страница")}
        </Button>
        <small>{tr("До 50 строк на странице · выбор до 100 задач")}</small>
      </div>
      <Dialog open={settings} onOpenChange={setSettings}>
        <DialogContent container={host} className="table-settings">
          <DialogHeader>
            <DialogTitle>{tr("Колонки таблицы")}</DialogTitle>
            <DialogDescription>{tr("Настройте видимость, порядок и ширину колонок.")}</DialogDescription>
          </DialogHeader>
          {columns.map((c, i) => (
            <div className="table-setting" key={c.key}>
              <label>
                <input
                  type="checkbox"
                  checked={!c.hidden}
                  disabled={c.key === "title"}
                  onChange={(e) => changeCol(c.key, { hidden: !e.target.checked })}
                />
                {title(c.key)}
              </label>
              <Input
                type="number"
                min={90}
                max={640}
                aria-label={tr("Ширина {0}", title(c.key))}
                value={c.width}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (n >= 90 && n <= 640) changeCol(c.key, { width: n });
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("Выше {0}", title(c.key))}
                disabled={i === 0}
                onClick={() => moveCol(c.key, -1)}
              >
                <ArrowUp size={14} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("Ниже {0}", title(c.key))}
                disabled={i === columns.length - 1}
                onClick={() => moveCol(c.key, 1)}
              >
                <ArrowDown size={14} />
              </Button>
            </div>
          ))}
          <Button onClick={() => setSettings(false)}>{tr("Готово")}</Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
function TableRow({
  task,
  selected,
  onSelect,
  disabled,
  visible,
  cell,
  expanded,
  project,
  drafts,
  setDrafts,
  onOpen,
}: {
  task: QueryTask;
  selected: boolean;
  onSelect: (t: QueryTask, c: boolean) => void;
  disabled: boolean;
  visible: ViewLayout["columns"];
  cell: (t: QueryTask, key: string) => ReactNode;
  expanded: "children" | "checklist" | undefined;
  project: Project;
  drafts: StructureDrafts;
  setDrafts: Dispatch<SetStateAction<StructureDrafts>>;
  onOpen: (ref: string) => void;
}) {
  return (
    <>
      <tr data-testid="task-row" data-task-id={task.id} className={selected ? "selected" : ""}>
        <td>
          <input
            type="checkbox"
            aria-label={tr("Выбрать {0}", task.title)}
            checked={selected}
            disabled={disabled}
            onChange={(e) => onSelect(task, e.target.checked)}
          />
        </td>
        {visible.map((c) => (
          <td key={c.key} style={{ minWidth: c.width, width: c.width }}>
            {cell(task, c.key)}
          </td>
        ))}
      </tr>
      {expanded && (
        <tr className="table-expanded">
          <td />
          <td colSpan={visible.length}>
            {expanded === "children" ? (
              <TaskTree
                task={task}
                project={project}
                drafts={drafts}
                setDrafts={setDrafts}
                onOpen={onOpen}
                inline
              />
            ) : (
              <Checklist task={task} project={project} drafts={drafts} setDrafts={setDrafts} inline />
            )}
          </td>
        </tr>
      )}
    </>
  );
}
