import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, CalendarDays, Flag, UserRound, Tag } from "lucide-react";
import { ApiError } from "@polka/api-client";
import type { Task, Project, FieldValue } from "@polka/contracts";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuGroup,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { useCommand } from "../../app/use-command.js";
import { useBoardRefresh } from "../views/board/management.js";
import { FieldEditor, useFields } from "./fields.js";
import {
  AssigneePicker,
  InlinePriorityPicker,
  PriorityMark,
  PriorityOptions,
  priorityLabels,
  TaskDateField,
} from "./task-pickers.js";
import "./quick-stickers.css";
type Update = Parameters<typeof client.updateTask>[1];
type Draft = { value: FieldValue | null; version: number };
const labels: Record<string, string> = {
  get dueDate() {
    return tr("Срок");
  },
  get assignees() {
    return tr("Исполнители");
  },
  get priority() {
    return tr("Приоритет");
  },
};
export function QuickStickers({
  task,
  project,
}: {
  task: Pick<Task, "id" | "key" | "title" | "boardArchived">;
  project: Project;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState<string | null>(null),
    [open, setOpen] = useState(false),
    [draft, setDraft] = useState<Draft | null>(null),
    [validation, setValidation] = useState(""),
    [conflict, setConflict] = useState(false);
  const [dateValid, setDateValid] = useState(true);
  const refresh = useBoardRefresh();
  const fields = useFields(project.id);
  const record = useQuery({
    queryKey: ["task-card", task.key],
    queryFn: () => client.task(task.key),
    enabled: kind !== null,
  });
  const members = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => client.members(project.id),
    enabled: kind === "assignees" || Boolean(kind?.startsWith("field:")),
  });
  const field = fields.data?.find((f) => "field:" + f.id === kind && !f.archived);
  const saved = record.data?.fields?.find((v) => v.fieldId === field?.id);
  const mutation = useCommand<Update>(
    (input) => client.updateTask(task.id, input),
    () => {
      refresh();
      setOpen(false);
      setKind(null);
      setDraft(null);
      setValidation("");
      setConflict(false);
    },
    refresh,
  );
  useEffect(() => {
    if (!kind || !record.data || draft || record.isFetching) return;
    const card = record.data;
    const value =
      kind === "dueDate"
        ? card.dueDate
        : kind === "priority"
          ? card.priority
          : kind === "assignees"
            ? card.assignees.map((a) => a.id)
            : (card.fields?.find((v) => "field:" + v.fieldId === kind)?.value ?? null);
    setDraft({ value, version: card.version });
  }, [kind, record.data, record.isFetching, draft]);
  const isConflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  useEffect(() => {
    if (isConflict) setConflict(true);
  }, [isConflict]);
  const canEdit =
    project.capabilities.includes("edit_fields") &&
    !project.archived &&
    !record.data?.archived &&
    !record.data?.deleted &&
    !record.data?.boardArchived;
  const choose = (value: string) => {
    if (mutation.frozen) {
      setOpen(true);
      return;
    }
    setDateValid(true);
    setKind(value);
    setDraft(null);
    setValidation("");
    setConflict(false);
    setOpen(true);
  };
  const change = (value: FieldValue | null) => {
    if (draft) setDraft({ ...draft, value });
    setValidation("");
  };
  const send = () => {
    if (!draft || !record.data || !canEdit || conflict) return;
    let payload: Update["payload"];
    if (kind === "dueDate") {
      const dueDate = typeof draft.value === "string" && draft.value ? draft.value : null;
      if (dueDate && record.data.startDate && dueDate < record.data.startDate) {
        setValidation(tr("Срок не может быть раньше начала задачи."));
        return;
      }
      payload = dueDate ? { dueDate } : { dueDate: null, startDate: null };
    } else if (kind === "priority") payload = { priority: draft.value as Task["priority"] };
    else if (kind === "assignees") payload = { assigneeIds: Array.isArray(draft.value) ? draft.value : [] };
    else if (field) payload = { fields: { [field.id]: draft.value } };
    else return;
    mutation.submit({ commandId: crypto.randomUUID(), expectedVersion: draft.version, payload });
  };
  if (!project.capabilities.includes("edit_fields") || project.archived || task.boardArchived) return null;
  const title = field?.name ?? (kind ? labels[kind] : tr("Стикер"));
  const eligible = members.data?.filter((m) => m.active && m.role !== "guest") ?? [];
  return (
    <div className="quick-stickers" ref={host} data-quick-sticker onDragStart={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className="quick-sticker-trigger"
              aria-label={tr("Прикрепить стикер: {0}", task.title)}
            />
          }
        >
          <Plus size={13} />
        </DropdownMenuTrigger>
        <DropdownMenuContent container={host} className="quick-sticker-menu">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{tr("Свойства задачи")}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => choose("assignees")}>
              <UserRound size={15} /> {tr("Исполнитель")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => choose("dueDate")}>
              <CalendarDays size={15} /> {tr("Срок")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => choose("priority")}>
              <Flag size={15} /> {tr("Приоритет")}
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {!!fields.data?.some((f) => !f.archived) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>{tr("Поля проекта")}</DropdownMenuLabel>
                {(fields.data ?? [])
                  .filter((f) => !f.archived)
                  .map((f) => (
                    <DropdownMenuItem key={f.id} onClick={() => choose("field:" + f.id)}>
                      <Tag size={15} />
                      {f.name}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
            </>
          )}
          {fields.isError && (
            <DropdownMenuItem onClick={() => void fields.refetch()}>
              {tr("Повторить загрузку стикеров")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!mutation.isPending) setOpen(value);
        }}
      >
        <DialogContent
          container={host}
          className="quick-sticker-dialog"
          closeLabel={tr("Закрыть редактор стикера")}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{task.title}</DialogDescription>
          </DialogHeader>
          {record.isPending && <p role="status">{tr("Загружаем задачу…")}</p>}
          {record.isError && (
            <p role="alert">
              {tr("Задача недоступна.")}{" "}
              <Button variant="outline" onClick={() => void record.refetch()}>
                {tr("Повторить")}
              </Button>
            </p>
          )}
          {draft && record.data && (
            <>
              {kind === "dueDate" && (
                <TaskDateField
                  label={tr("Срок задачи")}
                  min={record.data.startDate ?? "2000-01-01"}
                  value={typeof draft.value === "string" ? draft.value : null}
                  disabled={!canEdit || mutation.frozen}
                  onChange={change}
                  onValidityChange={setDateValid}
                  calendarInline
                />
              )}
              {kind === "priority" && (
                <InlinePriorityPicker
                  value={draft.value as Task["priority"]}
                  disabled={!canEdit || mutation.frozen}
                  onChange={change}
                />
              )}
              {kind === "assignees" && (
                <>
                  {members.isPending && <p role="status">{tr("Загружаем участников…")}</p>}
                  {members.isError && (
                    <p role="alert">
                      {tr("Участники недоступны.")}{" "}
                      <Button onClick={() => void members.refetch()}>{tr("Повторить")}</Button>
                    </p>
                  )}
                  {members.isSuccess && (
                    <AssigneePicker
                      inline
                      people={[
                        ...eligible.map((person) => ({ id: person.userId, name: person.name })),
                        ...record.data.assignees
                          .filter((person) => !eligible.some((m) => m.userId === person.id))
                          .map((person) => ({ ...person, inactive: true })),
                      ]}
                      value={Array.isArray(draft.value) ? draft.value : []}
                      disabled={!canEdit || mutation.frozen}
                      onChange={change}
                    />
                  )}
                </>
              )}
              {field && (
                <FieldEditor
                  field={field}
                  value={draft.value}
                  saved={saved}
                  onChange={change}
                  disabled={!canEdit || mutation.frozen}
                  people={eligible.map((m) => ({ id: m.userId, name: m.name }))}
                />
              )}
            </>
          )}
          {(mutation.isError || validation) && (
            <p role="alert">
              {validation ||
                (conflict
                  ? tr("Задача изменилась. Ваш выбор сохранён; перечитайте версию перед сохранением.")
                  : explain(mutation.error, tr("Сохранение не подтверждено. Повторите ту же команду.")))}
            </p>
          )}
          {conflict && (
            <Button
              variant="outline"
              onClick={async () => {
                const r = await record.refetch();
                if (r.isSuccess && r.data && draft) {
                  setDraft({ ...draft, version: r.data.version });
                  setConflict(false);
                }
              }}
            >
              {tr("Перечитать текущую версию")}
            </Button>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={mutation.isPending} onClick={() => setOpen(false)}>
              {tr("Закрыть")}
            </Button>
            <Button
              disabled={
                !draft ||
                !canEdit ||
                (kind === "dueDate" && !dateValid) ||
                mutation.isPending ||
                conflict ||
                (kind === "assignees" && !members.isSuccess)
              }
              onClick={send}
            >
              {mutation.isPending
                ? tr("Сохраняем…")
                : mutation.frozen
                  ? tr("Повторить сохранение")
                  : tr("Сохранить стикер")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function BoardPrioritySticker({ task, project }: { task: Task; project: Project }) {
  if (task.priority === "none") return null;
  if (
    !project.capabilities.includes("edit_fields") ||
    project.archived ||
    task.boardArchived ||
    task.archived ||
    task.deleted
  )
    return (
      <span className="task-board-priority" data-priority={task.priority}>
        <PriorityMark value={task.priority} />
        {priorityLabels[task.priority]}
      </span>
    );
  return <EditablePrioritySticker task={task} />;
}
function EditablePrioritySticker({ task }: { task: Task }) {
  const host = useRef<HTMLSpanElement>(null);
  const [command, setCommand] = useState<Update | null>(null);
  const refresh = useBoardRefresh();
  const mutation = useCommand<Update>(
    (update) => client.updateTask(task.id, update),
    () => {
      setCommand(null);
      refresh();
    },
    refresh,
  );
  const content = (
    <>
      <PriorityMark value={task.priority} />
      {priorityLabels[task.priority]}
    </>
  );
  const change = (priority: Task["priority"]) => {
    if (priority === task.priority || mutation.frozen) return;
    const update = { commandId: crypto.randomUUID(), expectedVersion: task.version, payload: { priority } };
    setCommand(update);
    mutation.submit(update);
  };
  return (
    <span
      ref={host}
      className="task-board-priority-host"
      data-quick-sticker
      onDragStart={(event) => event.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={mutation.frozen}
          render={
            <button
              type="button"
              className="task-board-priority"
              data-priority={task.priority}
              aria-label={tr("Изменить приоритет: {0}", priorityLabels[task.priority])}
            />
          }
        >
          {content}
        </DropdownMenuTrigger>
        <DropdownMenuContent container={host} className="task-priority-menu">
          <PriorityOptions value={task.priority} onChange={change} />
        </DropdownMenuContent>
      </DropdownMenu>
      {mutation.isError && (
        <span className="task-board-priority-error" role="alert">
          {explain(mutation.error, tr("Изменение приоритета не подтверждено."))}
          {mutation.frozen && command && (
            <button type="button" onClick={() => mutation.submit(command)}>
              {tr("Повторить")}
            </button>
          )}
        </span>
      )}
    </span>
  );
}
