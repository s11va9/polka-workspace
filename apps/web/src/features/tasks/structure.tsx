import { localDateFormat, tr } from "@polka/ui/locale";
import { useChoiceSearch, useTaskChoices } from "./task-choices.js";
import { QuickStickers } from "./quick-stickers.js";
import { useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Project,
  Task,
  TaskStructure,
  ChecklistCommand,
  CreateTask,
  UpdateTask,
} from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import {
  CheckCircle2,
  Check,
  ChevronUp,
  ListTree,
  Plus,
  ArrowUp,
  ArrowDown,
  X,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import "./structure.css";
type TreeCommand = { kind: "create"; input: CreateTask } | { kind: "move"; id: string; input: UpdateTask };
export type StructureDraft = {
  text?: string | undefined;
  childTitle?: string | undefined;
  attachId?: string | undefined;
  editing?: { id: string; text: string; assigneeId: string; dueDate: string } | undefined;
  pending?: ChecklistCommand | undefined;
  pendingTree?: TreeCommand | undefined;
};
export type StructureDrafts = Record<string, StructureDraft>;
export type StructureProps = {
  task: Pick<Task, "id" | "projectId" | "archived" | "deleted" | "boardArchived">;
  project: Project;
  drafts: StructureDrafts;
  setDrafts: Dispatch<SetStateAction<StructureDrafts>>;
};
function useStructure(task: Pick<Task, "id">) {
  return useQuery({ queryKey: ["task-structure", task.id], queryFn: () => client.taskStructure(task.id) });
}
function useRefresh(task: Pick<Task, "id" | "projectId" | "archived" | "deleted" | "boardArchived">) {
  const cache = useQueryClient();
  return (after?: TaskStructure) => {
    if (after)
      cache.setQueryData<TaskStructure>(["task-structure", task.id], (old) =>
        old && old.version > after.version ? old : after,
      );
    for (const key of [
      "task-structure",
      "task-card",
      "tasks",
      "projects",
      "boards",
      "board",
      "board-column",
      "task-query",
      "my-work",
      "personal",
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  };
}
export function Checklist({
  task,
  project,
  drafts,
  setDrafts,
  inline = false,
}: StructureProps & { inline?: boolean }) {
  const host = useRef<HTMLElement>(null);
  const q = useStructure(task),
    refresh = useRefresh(task);
  const [error, setError] = useState("");
  const draft = drafts[task.id] ?? {};
  const edit = (change: Partial<StructureDraft>) =>
    setDrafts((all) => ({ ...all, [task.id]: { ...all[task.id], ...change } }));
  const canEdit =
      project.capabilities.includes("edit_fields") && !task.archived && !task.deleted && !task.boardArchived,
    canCheck =
      project.capabilities.includes("change_status") &&
      !task.archived &&
      !task.deleted &&
      !task.boardArchived;
  const members = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => client.members(project.id),
    enabled: canEdit && !inline,
  });
  const mutation = useMutation({
    mutationFn: (input: ChecklistCommand) =>
      client.editChecklist(
        task.id,
        JSON.parse(JSON.stringify(input)) as Parameters<typeof client.editChecklist>[1],
      ),
    onSuccess: (after, sent) => {
      refresh(after);
      setError("");
      setDrafts((all) => {
        const current = all[task.id] ?? {};
        return {
          ...all,
          [task.id]: {
            ...current,
            pending: current.pending?.commandId === sent.commandId ? undefined : current.pending,
            text:
              sent.payload.action === "add" && current.text?.trim() === sent.payload.text ? "" : current.text,
            editing:
              sent.payload.action === "update" &&
              sent.payload.text !== undefined &&
              current.editing?.id === sent.payload.itemId
                ? undefined
                : current.editing,
          },
        };
      });
    },
    onError: (e) => {
      setError(
        explain(
          e,
          e instanceof ApiError && e.status === 409
            ? tr("Данные изменились. Ввод сохранён; повторите действие после обновления.")
            : tr("Не удалось сохранить. Ввод сохранён."),
        ),
      );
      if (e instanceof ApiError && e.status < 500) {
        edit({ pending: undefined });
        refresh();
      }
    },
  });
  const send = (payload: ChecklistCommand["payload"]) => {
    if (!q.data || draft.pending) return;
    const input = { commandId: crypto.randomUUID(), expectedVersion: q.data.version, payload };
    edit({ pending: input });
    mutation.mutate(input);
  };
  const busy = mutation.isPending || Boolean(draft.pending) || !q.isSuccess;
  if (q.isPending) return <p aria-live="polite">{tr("Загружаем чек-лист…")}</p>;
  if (q.isError || !q.data)
    return (
      <p role="alert">
        {tr("Чек-лист недоступен.")}{" "}
        <Button variant="ghost" onClick={() => void q.refetch()}>
          {tr("Повторить загрузку")}
        </Button>
      </p>
    );
  const done = q.data.checklist.filter((i) => i.done).length;
  return (
    <section
      ref={host}
      className={`task-checklist ${inline ? "inline" : ""}`}
      aria-label={tr("Чек-лист задачи")}
    >
      {!inline && (
        <h3>
          {tr("Чек-лист")}{" "}
          <span>
            {done}/{q.data.checklist.length}
          </span>
        </h3>
      )}
      <progress
        value={done}
        max={q.data.checklist.length || 1}
        aria-label={tr("Выполненные пункты чек-листа")}
      />
      {error && (
        <p role="alert" className="task-card-error">
          {error}
        </p>
      )}
      {draft.pending && !mutation.isPending && (
        <Button onClick={() => mutation.mutate(draft.pending!)}>
          {tr("Повторить сохранение чек-листа")}
        </Button>
      )}
      <ul>
        {q.data.checklist.map((item, index) => (
          <li key={item.id}>
            <div className="checklist-item-line">
              <label>
                <input
                  type="checkbox"
                  checked={
                    draft.pending?.payload.action === "update" &&
                    draft.pending.payload.itemId === item.id &&
                    draft.pending.payload.done !== undefined
                      ? draft.pending.payload.done
                      : item.done
                  }
                  disabled={busy || !canCheck}
                  onChange={(e) => send({ action: "update", itemId: item.id, done: e.target.checked })}
                />
                <span className={item.done ? "checked" : ""}>{item.text}</span>
              </label>
              {!inline && canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon"
                        className="checklist-item-menu"
                        aria-label={tr("Действия пункта {0}", item.text)}
                        disabled={busy}
                      />
                    }
                  >
                    <MoreHorizontal size={16} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent container={host} className="shell-board-menu">
                    <DropdownMenuItem
                      aria-label={tr("Редактировать пункт {0}", item.text)}
                      onClick={() =>
                        edit({
                          editing: {
                            id: item.id,
                            text: item.text,
                            assigneeId: item.assignee?.id ?? "",
                            dueDate: item.dueDate ?? "",
                          },
                        })
                      }
                    >
                      <Pencil size={14} /> {tr("Редактировать")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={index === 0}
                      aria-label={tr("Поднять пункт {0}", item.text)}
                      onClick={() => {
                        const ids = q.data!.checklist.map((i) => i.id);
                        [ids[index - 1], ids[index]] = [ids[index]!, ids[index - 1]!];
                        send({ action: "reorder", itemIds: ids });
                      }}
                    >
                      <ArrowUp size={14} /> {tr("Поднять")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={index === q.data!.checklist.length - 1}
                      aria-label={tr("Опустить пункт {0}", item.text)}
                      onClick={() => {
                        const ids = q.data!.checklist.map((i) => i.id);
                        [ids[index], ids[index + 1]] = [ids[index + 1]!, ids[index]!];
                        send({ action: "reorder", itemIds: ids });
                      }}
                    >
                      <ArrowDown size={14} /> {tr("Опустить")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      aria-label={tr("Удалить пункт {0}", item.text)}
                      onClick={() => send({ action: "remove", itemId: item.id })}
                    >
                      <X size={14} /> {tr("Удалить")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            {(item.assignee || item.dueDate) && (
              <small>
                {item.assignee?.name}
                {item.assignee && !item.assignee.active ? tr(" · не в проекте") : ""}
                {item.assignee && item.dueDate ? " · " : ""}
                {item.dueDate &&
                  localDateFormat({
                    day: "numeric",
                    month: "short",
                    timeZone: "UTC",
                  }).format(new Date(item.dueDate + "T12:00:00Z"))}
              </small>
            )}
            {draft.editing?.id === item.id && !inline && (
              <form
                className="checklist-edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draft.editing?.text.trim())
                    send({
                      action: "update",
                      itemId: item.id,
                      text: draft.editing.text,
                      assigneeId: draft.editing.assigneeId || null,
                      dueDate: draft.editing.dueDate || null,
                    });
                }}
              >
                <Input
                  aria-label={tr("Текст пункта")}
                  maxLength={300}
                  value={draft.editing.text}
                  disabled={busy}
                  onChange={(e) => edit({ editing: { ...draft.editing!, text: e.target.value } })}
                />
                <label>
                  {tr("Ответственный")}
                  <select
                    aria-label={tr("Ответственный за пункт")}
                    value={draft.editing.assigneeId}
                    disabled={busy || !members.isSuccess}
                    onChange={(e) => edit({ editing: { ...draft.editing!, assigneeId: e.target.value } })}
                  >
                    <option value="">{tr("Не назначен")}</option>
                    {members.data
                      ?.filter((m) => m.active && m.role !== "guest")
                      .map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.name}
                        </option>
                      ))}
                    {item.assignee &&
                      !members.data?.some(
                        (m) => m.userId === item.assignee!.id && m.active && m.role !== "guest",
                      ) && (
                        <option value={item.assignee.id}>
                          {item.assignee.name} {tr("· не в проекте")}
                        </option>
                      )}
                  </select>
                </label>
                <label>
                  {tr("Срок")}
                  <Input
                    type="date"
                    aria-label={tr("Срок пункта")}
                    min="2000-01-01"
                    max="2199-12-31"
                    value={draft.editing.dueDate}
                    disabled={busy}
                    onChange={(e) => edit({ editing: { ...draft.editing!, dueDate: e.target.value } })}
                  />
                </label>
                {members.isError && (
                  <p role="alert">
                    {tr("Участники недоступны.")}{" "}
                    <Button type="button" onClick={() => void members.refetch()}>
                      {tr("Повторить")}
                    </Button>
                  </p>
                )}
                <Button type="submit" disabled={busy || !draft.editing.text.trim()}>
                  {tr("Сохранить пункт")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => edit({ editing: undefined })}
                >
                  {tr("Отмена")}
                </Button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {!inline && canEdit && (
        <form
          className="structure-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.text?.trim()) send({ action: "add", text: draft.text });
          }}
        >
          <Input
            aria-label={tr("Новый пункт чек-листа")}
            placeholder={tr("Добавить пункт…")}
            value={draft.text ?? ""}
            maxLength={300}
            disabled={busy || q.data.checklist.length >= 200}
            onChange={(e) => edit({ text: e.target.value })}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !draft.text?.trim() || q.data.checklist.length >= 200}
            aria-label={tr("Добавить пункт чек-листа")}
          >
            <Plus size={15} />
          </Button>
        </form>
      )}
    </section>
  );
}
export function TaskTree({
  task,
  project,
  drafts,
  setDrafts,
  onOpen,
  inline = false,
}: StructureProps & { onOpen: (ref: string) => void; inline?: boolean }) {
  const q = useStructure(task),
    refresh = useRefresh(task);
  const [error, setError] = useState("");
  const draft = drafts[task.id] ?? {};
  const edit = (change: Partial<StructureDraft>) =>
    setDrafts((all) => ({ ...all, [task.id]: { ...all[task.id], ...change } }));
  const manage =
      project.capabilities.includes("manage_structure") &&
      !task.archived &&
      !task.deleted &&
      !task.boardArchived,
    create =
      project.capabilities.includes("create") && !task.archived && !task.deleted && !task.boardArchived;
  const search = useChoiceSearch();
  const candidates = useTaskChoices(project.id, search.term, manage && !inline);
  const choices = candidates.data?.pages.flatMap((page) => page.tasks) ?? [];
  const mutation = useMutation({
    mutationFn: (command: TreeCommand) =>
      command.kind === "create"
        ? client.createTask(
            JSON.parse(JSON.stringify(command.input)) as Parameters<typeof client.createTask>[0],
          )
        : client.updateTask(
            command.id,
            JSON.parse(JSON.stringify(command.input)) as Parameters<typeof client.updateTask>[1],
          ),
    onSuccess: (_, sent) => {
      refresh();
      setError("");
      setDrafts((all) => {
        const d = all[task.id] ?? {};
        return {
          ...all,
          [task.id]: {
            ...d,
            pendingTree: d.pendingTree === sent ? undefined : d.pendingTree,
            childTitle:
              sent.kind === "create" && d.childTitle?.trim() === sent.input.payload.title ? "" : d.childTitle,
            attachId:
              sent.kind === "move" && sent.input.payload.parentId === task.id && d.attachId === sent.id
                ? ""
                : d.attachId,
          },
        };
      });
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось изменить подзадачи. Ввод сохранён.")));
      if (e instanceof ApiError && e.status < 500) {
        edit({ pendingTree: undefined });
        refresh();
      }
    },
  });
  const send = (command: TreeCommand) => {
    if (draft.pendingTree) return;
    edit({ pendingTree: command });
    mutation.mutate(command);
  };
  const busy = mutation.isPending || Boolean(draft.pendingTree) || !q.isSuccess;
  if (q.isPending) return <p aria-live="polite">{tr("Загружаем подзадачи…")}</p>;
  if (q.isError || !q.data)
    return (
      <p role="alert">
        {tr("Подзадачи недоступны.")}{" "}
        <Button onClick={() => void q.refetch()}>{tr("Повторить загрузку")}</Button>
      </p>
    );
  return (
    <section className="task-tree" aria-label={tr("Подзадачи задачи")}>
      {!inline && (
        <>
          <h3>
            {tr("Подзадачи")}{" "}
            <span>
              {q.data.children.filter((t) => t.status === "done").length}/{q.data.children.length}
            </span>
          </h3>
          {q.data.parent && (
            <Button className="task-parent-link" variant="ghost" onClick={() => onOpen(q.data!.parent!.key)}>
              {tr("Родитель:")} {q.data.parent.title}
            </Button>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="task-card-error">
          {error}
        </p>
      )}
      {draft.pendingTree && !mutation.isPending && (
        <Button onClick={() => mutation.mutate(draft.pendingTree!)}>
          {tr("Повторить сохранение подзадачи")}
        </Button>
      )}
      <ul>
        {q.data.children.map((child) => (
          <li key={child.id}>
            <Button
              variant="ghost"
              aria-label={tr("Открыть подзадачу: {0}", child.title)}
              onClick={() => onOpen(child.key)}
            >
              {child.status === "done" ? <CheckCircle2 size={15} /> : <ListTree size={15} />}
              <span>{child.title}</span>
            </Button>
            <QuickStickers task={child} project={project} />
            {!inline && manage && (
              <Button
                disabled={busy}
                variant="ghost"
                className="unlink-subtask"
                aria-label={tr("Отвязать подзадачу {0}", child.title)}
                onClick={() =>
                  send({
                    kind: "move",
                    id: child.id,
                    input: {
                      commandId: crypto.randomUUID(),
                      expectedVersion: child.version,
                      payload: { parentId: null },
                    },
                  })
                }
              >
                <X size={14} />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!q.data.children.length && <p className="structure-empty">{tr("Подзадач пока нет")}</p>}
      {!inline && manage && create && (
        <form
          className="structure-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.childTitle?.trim())
              send({
                kind: "create",
                input: {
                  commandId: crypto.randomUUID(),
                  payload: { projectId: project.id, parentId: task.id, title: draft.childTitle },
                },
              });
          }}
        >
          <Input
            aria-label={tr("Название подзадачи")}
            placeholder={tr("Добавить подзадачу…")}
            maxLength={200}
            value={draft.childTitle ?? ""}
            disabled={busy || q.data.children.length >= 200}
            onChange={(e) => edit({ childTitle: e.target.value })}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !draft.childTitle?.trim() || q.data.children.length >= 200}
            aria-label={tr("Создать подзадачу")}
          >
            <Plus size={15} />
          </Button>
        </form>
      )}
      {!inline && manage && (
        <div className="structure-attach">
          <label>
            {tr("Найти подзадачу по названию или номеру")}
            <Input
              value={search.input}
              maxLength={160}
              disabled={busy}
              onChange={(e) => {
                search.setInput(e.target.value);
                edit({ attachId: "" });
              }}
            />
          </label>
          <label>
            {tr("Привязать существующую задачу")}
            <select
              aria-label={tr("Существующая подзадача")}
              value={draft.attachId ?? ""}
              disabled={busy || search.settling || !candidates.isSuccess}
              onChange={(e) => edit({ attachId: e.target.value })}
            >
              <option value="">{tr("Выберите задачу")}</option>
              {choices
                .filter((t) => t.id !== task.id && t.parentId !== task.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.key} · {t.title}
                  </option>
                ))}
            </select>
          </label>
          {candidates.isError && (
            <Button variant="ghost" onClick={() => void candidates.refetch()}>
              {tr("Повторить поиск")}
            </Button>
          )}
          {candidates.hasNextPage && (
            <Button
              variant="ghost"
              disabled={candidates.isFetchingNextPage}
              onClick={() => void candidates.fetchNextPage()}
            >
              {tr("Ещё подходящие задачи")}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={busy || search.settling || !choices.some((choice) => choice.id === draft.attachId)}
            onClick={() => {
              const child = choices.find((t) => t.id === draft.attachId);
              if (child)
                send({
                  kind: "move",
                  id: child.id,
                  input: {
                    commandId: crypto.randomUUID(),
                    expectedVersion: child.version,
                    payload: { parentId: task.id },
                  },
                });
            }}
          >
            {tr("Привязать")}
          </Button>
        </div>
      )}
    </section>
  );
}
export function TaskStructurePreview(props: StructureProps & { task: Task; onOpen: (ref: string) => void }) {
  const [expanded, setExpanded] = useState<"checklist" | "children" | null>(null),
    id = useId();
  const { task } = props;
  return (
    <>
      <div className="task-structure-summary">
        {(task.checklistProgress?.total ?? 0) > 0 && (
          <Button
            variant="ghost"
            aria-label={tr(
              "Чек-лист {0}: {1}/{2}",
              task.title,
              task.checklistProgress!.done,
              task.checklistProgress!.total,
            )}
            aria-expanded={expanded === "checklist"}
            aria-controls={id}
            onClick={() => setExpanded(expanded === "checklist" ? null : "checklist")}
          >
            <Check size={13} />
            {task.checklistProgress!.done}/{task.checklistProgress!.total}
            {expanded === "checklist" && <ChevronUp size={12} />}
          </Button>
        )}
        {(task.subtaskProgress?.total ?? 0) > 0 && (
          <Button
            variant="ghost"
            aria-label={tr(
              "Подзадачи {0}: {1}/{2}",
              task.title,
              task.subtaskProgress!.done,
              task.subtaskProgress!.total,
            )}
            aria-expanded={expanded === "children"}
            aria-controls={id}
            onClick={() => setExpanded(expanded === "children" ? null : "children")}
          >
            <ListTree size={13} />
            {task.subtaskProgress!.done}/{task.subtaskProgress!.total}
            {expanded === "children" && <ChevronUp size={12} />}
          </Button>
        )}
      </div>
      <div id={id} hidden={!expanded}>
        {expanded === "checklist" && <Checklist {...props} inline />}
        {expanded === "children" && <TaskTree {...props} inline />}
      </div>
    </>
  );
}
