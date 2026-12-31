import { localDateFormat, tr } from "@polka/ui/locale";
import { BoardPrioritySticker, QuickStickers } from "./quick-stickers.js";
import { NumberTotals } from "./systemstickers/summaries.js";
import type { NumberTotal } from "@polka/contracts";
import { ExportPanel } from "../migration/basicexport/index.js";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type DragEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Project, Task, Board, MovePlacement, QuerySpec, ViewLayout } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { Plus, CheckCircle2, CalendarDays, CalendarClock, CircleAlert, MoreHorizontal } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  ContextMenu,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { TaskStructurePreview, type StructureDrafts } from "./structure.js";
import { TaskRecovery } from "./history.js";
import { Stickers, FieldSettings } from "./fields.js";
import { BoardManagement, useBoardRefresh, tones, toneNames } from "../views/board/management.js";
import { BoardCanvas } from "../views/board/canvas.js";
import { PersonLink, initials } from "../identity/person-link.js";
import { BoardJump, useBoardSpotlight } from "../views/board/jump.js";
import { QueryToolbar, defaultQuery, defaultLayout } from "../views/query/index.js";
import { ColumnPage, FilteredColumn } from "../views/query/column.js";
import { useTaskFilter } from "../views/query/use-task-filter.js";
import type { TableDraft } from "../views/table/index.js";
import { MoveTaskDialog } from "../views/board/move.js";
import { AssigneePicker, PriorityPicker, TaskDateField } from "./task-pickers.js";
import { formatCount } from "../shared/format.js";
const TaskTable = lazy(() => import("../views/table/index.js").then((m) => ({ default: m.TaskTable })));
const CalendarView = lazy(() =>
  import("../planning/dates/index.js").then((m) => ({ default: m.CalendarView })),
);
const GanttView = lazy(() => import("../planning/gantt/index.js").then((m) => ({ default: m.GanttView })));
type CreateTask = Parameters<typeof client.createTask>[0];
type UpdateTask = Parameters<typeof client.updateTask>[1];
type CreateProperties = Pick<CreateTask["payload"], "assigneeIds" | "dueDate" | "priority">;
export type TaskDraft = {
  title: string;
  commandId?: string | undefined;
  columnId?: string | undefined;
  properties?: CreateProperties | undefined;
  table?: TableDraft | undefined;
  querySpec?: QuerySpec | undefined;
  layout?: ViewLayout | undefined;
};
const boardDate = localDateFormat({ day: "numeric", month: "short" });
const boardDateWithYear = localDateFormat({ day: "numeric", month: "short", year: "numeric" });
// Due date tone on the board: open tasks due today or earlier stand out; finished ones never do.
function dueTone(task: Task) {
  if (!task.dueDate || task.status === "done") return "";
  const today = new Date().toLocaleDateString("sv");
  return task.dueDate < today ? "overdue" : task.dueDate === today ? "today" : "";
}
function BoardDueDate({ task }: { task: Task }) {
  if (!task.dueDate) return <span className="shell-task-due" />;
  const tone = dueTone(task);
  const date = new Date(task.dueDate + "T12:00:00");
  const Icon = tone === "overdue" ? CircleAlert : tone === "today" ? CalendarClock : CalendarDays;
  const state = tone === "overdue" ? tr("Просрочено") : tone === "today" ? tr("Сегодня") : tr("Срок");
  return (
    <span className={`shell-task-due ${tone}`} title={state}>
      <Icon size={13} aria-hidden="true" />
      <span className="sr-only">{state}: </span>
      <time dateTime={task.dueDate}>
        {(date.getFullYear() === new Date().getFullYear() ? boardDate : boardDateWithYear).format(date)}
      </time>
    </span>
  );
}
// A stable colour per person, so the same assignee looks the same on every card.
const personTone = (id: string) => [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 6;
function Assignees({ people }: { people: Task["assignees"] }) {
  const names = people.map((a) => a.name).join(", ");
  return (
    <span className="shell-task-avatars" title={names}>
      {people.slice(0, 2).map((a) => (
        <PersonLink
          key={a.id}
          id={a.id}
          name={a.name}
          active={a.active}
          className={`shell-task-avatar tone-${personTone(a.id)}`}
        >
          {initials(a.name)}
        </PersonLink>
      ))}
      {people.length > 2 && (
        <span className="shell-task-avatar more" aria-hidden="true">
          +{people.length - 2}
        </span>
      )}
      <span className="sr-only">
        {tr("Исполнители:")} {names}
      </span>
    </span>
  );
}
// Board moves and covers in flight; the project header shows them as a small spinner (SavingIndicator).
export const boardSaveKey = ["board-save"];
function MissingPlacement({
  id,
  boardId,
  onOpen,
  onReset,
}: {
  id: string;
  boardId: string;
  onOpen: (id: string) => void;
  onReset: () => void;
}) {
  const task = useQuery({ queryKey: ["task-card", id], queryFn: () => client.task(id), retry: false });
  const moved =
    task.isSuccess &&
    task.data.boardId &&
    task.data.boardId !== boardId &&
    !task.data.archived &&
    !task.data.boardArchived;
  return (
    <div className="shell-message" role="status">
      {task.isPending
        ? tr("Уточняем расположение задачи…")
        : moved
          ? tr("Задача перенесена на другую доску.")
          : tr("Задача недоступна на этой доске.")}
      {task.isSuccess && (
        <Button variant="link" onClick={() => onOpen(id)}>
          {tr("Открыть сведения")}
        </Button>
      )}
      {moved && task.data && <BoardJump task={task.data} />}
      <Button variant="ghost" onClick={onReset}>
        {tr("Закрыть")}
      </Button>
    </div>
  );
}
export function TaskSurface({
  project,
  me,
  view,
  createRequested,
  onCreateOpened,
  boardId,
  focusTask,
  clearFocus,
  boards,
  onBoardSelect,
  onArchiveProject,
  onOpen,
  draft,
  onDraftChange,
  structureDrafts,
  setStructureDrafts,
}: {
  project: Project;
  me: string;
  view: "board" | "list" | "calendar" | "gantt";
  createRequested: boolean;
  onCreateOpened: () => void;
  boardId: string;
  focusTask: string | undefined;
  clearFocus: () => void;
  boards: Board[];
  onBoardSelect: (id: string) => void;
  onArchiveProject: (opener: HTMLButtonElement | null) => void;
  onOpen: (id: string) => void;
  draft: TaskDraft;
  onDraftChange: Dispatch<SetStateAction<TaskDraft>>;
  structureDrafts: StructureDrafts;
  setStructureDrafts: Dispatch<SetStateAction<StructureDrafts>>;
}) {
  const toolsOpener = useRef<HTMLButtonElement>(null);
  const [fieldsRequest, setFieldsRequest] = useState(0),
    [recoveryRequest, setRecoveryRequest] = useState(0);
  const host = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    refresh = useBoardRefresh(),
    dragged = useRef<Task | null>(null);
  const [error, setError] = useState(""),
    [createOpen, setCreateOpen] = useState(false),
    [fromColumn, setFromColumn] = useState(false),
    [manage, setManage] = useState<string | null>(null),
    [exportOpen, setExportOpen] = useState(false),
    [moveTask, setMoveTask] = useState<Task | null>(null);
  // Reveal the canonical card even if the opening view had filters or a different sort.
  const spec = focusTask ? defaultQuery : (draft.querySpec ?? defaultQuery),
    layout = draft.layout ?? defaultLayout;
  const setSpec: Dispatch<SetStateAction<QuerySpec>> = (update) => {
    if (focusTask) clearFocus();
    onDraftChange((cur) => ({
      ...cur,
      querySpec:
        typeof update === "function"
          ? update(focusTask ? defaultQuery : (cur.querySpec ?? defaultQuery))
          : update,
    }));
  };
  const setLayout: Dispatch<SetStateAction<ViewLayout>> = (update) =>
    onDraftChange((cur) => ({
      ...cur,
      layout: typeof update === "function" ? update(cur.layout ?? defaultLayout) : update,
    }));
  const {
    effectiveSpec,
    filtered: applyingFilter,
    totalQuery,
  } = useTaskFilter(project.id, boardId, spec, view === "board");
  const filtered = !focusTask && applyingFilter;
  const paused =
    focusTask &&
    draft.querySpec &&
    (draft.querySpec.all.length > 0 ||
      draft.querySpec.any.length > 0 ||
      draft.querySpec.sort.field !== "rank" ||
      draft.querySpec.sort.direction !== "asc");
  const [heldMove, setHeldMove] = useState<{ taskId: string; input: MovePlacement }>(),
    [heldCover, setHeldCover] = useState<{ taskId: string; input: UpdateTask }>();
  const q = useQuery({
    queryKey: focusTask ? ["board", boardId, focusTask] : ["board", boardId],
    queryFn: () => client.board(boardId, focusTask),
    enabled: !!boardId,
  });
  const b = q.data?.board;
  const canCreate = project.capabilities.includes("create") && !project.archived && !b?.archived,
    canEdit = project.capabilities.includes("edit_fields") && !b?.archived,
    canChange = project.capabilities.includes("change_status") && !b?.archived;
  const [createDateValid, setCreateDateValid] = useState(true);
  const createSubmitting = useRef(false);
  const members = useQuery({
    queryKey: ["members", project.id],
    queryFn: () => client.members(project.id),
    enabled: createOpen && canCreate,
  });
  const people = (members.data ?? []).filter((member) => member.active && member.role !== "guest");
  const setProperties = (properties: CreateProperties) =>
    onDraftChange((cur) => ({ ...cur, properties: { ...cur.properties, ...properties } }));
  const setCreateDueDate = (dueDate: string | null) =>
    onDraftChange((cur) => {
      const properties = { ...cur.properties };
      if (dueDate) properties.dueDate = dueDate;
      else delete properties.dueDate;
      return { ...cur, properties };
    });
  const create = useMutation({
    networkMode: "always",
    mutationFn: (cmd: CreateTask) => client.createTask(cmd),
    onSuccess: (_, sent) => {
      onDraftChange((cur) =>
        cur.commandId === sent.commandId
          ? { ...cur, title: "", commandId: undefined, columnId: undefined, properties: undefined }
          : cur,
      );
      setError("");
      setCreateOpen(false);
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Создание не подтверждено. Повторите с теми же параметрами.")));
      if (e instanceof ApiError && e.status < 500) onDraftChange((cur) => ({ ...cur, commandId: undefined }));
    },
    onSettled: () => {
      createSubmitting.current = false;
    },
  });
  const createLocked = create.isPending || !!draft.commandId;
  const move = useMutation({
    mutationKey: boardSaveKey,
    mutationFn: ({ taskId, input }: { taskId: string; input: MovePlacement }) =>
      client.movePlacement(taskId, input),
    onSuccess: () => {
      setHeldMove(undefined);
      setError("");
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Перенос не подтверждён. Повторите ту же команду.")));
      if (e instanceof ApiError && e.status < 500) {
        setHeldMove(undefined);
        refresh();
      }
    },
  });
  const cover = useMutation({
    mutationKey: boardSaveKey,
    mutationFn: ({ taskId, input }: { taskId: string; input: UpdateTask }) =>
      client.updateTask(taskId, input),
    onSuccess: () => {
      setHeldCover(undefined);
      setError("");
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Обложка не сохранена. Повторите.")));
      if (e instanceof ApiError && e.status < 500) {
        setHeldCover(undefined);
        refresh();
      }
    },
  });
  const cols = q.data?.columns ?? [];
  const found = focusTask && cols.some((c) => c.tasks.some((t) => t.id === focusTask));
  const { highlight, setTarget } = useBoardSpotlight(found ? focusTask : undefined);
  const createColumn =
    cols.find((c) => c.id === draft.columnId) ??
    (draft.columnId && (draft.commandId || fromColumn)
      ? undefined
      : (cols.find((c) => c.state === "todo") ?? cols[0]));
  const createColumnId = draft.commandId ? draft.columnId : createColumn?.id;
  const openCreate = (column?: string) => {
    if (!canCreate) return;
    setFromColumn(!!column && (!draft.commandId || draft.columnId === column));
    if (!draft.commandId && column !== draft.columnId)
      onDraftChange((cur) => ({ ...cur, columnId: column, commandId: undefined }));
    setCreateOpen(true);
    setTimeout(() => input.current?.focus(), 0);
  };
  useEffect(() => {
    if (!createRequested || !b) return;
    onCreateOpened();
    if (!canCreate) return;
    setFromColumn(false);
    setCreateOpen(true);
    setTimeout(() => input.current?.focus(), 0);
  }, [createRequested, b, canCreate, onCreateOpened]);
  const sendMove = (task: Task, columnId: string, beforeId: string | null) => {
    if (!b || heldMove || move.isPending || !canEdit || filtered) return;
    const cmd = {
      taskId: task.id,
      input: {
        commandId: crypto.randomUUID(),
        expectedVersion: task.version,
        sourceBoardVersion: b.version,
        destinationBoardVersion: b.version,
        payload: { sourceColumnId: task.columnId!, columnId, beforeId },
      },
    };
    setHeldMove(cmd);
    move.mutate(cmd);
  };
  const render = (task: Task) => (
    <ContextMenu.Root key={task.id}>
      <ContextMenu.Trigger
        render={<article />}
        draggable={canEdit && !heldMove && !filtered}
        onDragStart={(e) => {
          dragged.current = task;
          e.dataTransfer.setData("application/x-polka-task", task.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          dragged.current = null;
        }}
        onDragOver={(e) => {
          if (dragged.current) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (dragged.current && dragged.current.id !== task.id)
            sendMove(dragged.current, task.columnId!, task.id);
          dragged.current = null;
        }}
        className={`task-row shell-task-card ${task.status === "done" ? "completed" : ""}${highlight === task.id ? " board-card-found" : ""}`}
        data-testid="task-row"
        data-task-id={task.id}
      >
        {task.cover && (
          <div
            className={`board-cover ${task.cover}`}
            aria-label={tr("Обложка {0}", toneNames[task.cover])}
          />
        )}
        <div className="shell-task-title-row">
          <button
            ref={focusTask === task.id ? setTarget : undefined}
            className="shell-task-open"
            aria-keyshortcuts="Shift+F10"
            onKeyDown={(event) => {
              if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
              event.preventDefault();
              const rect = event.currentTarget.getBoundingClientRect();
              event.currentTarget.dispatchEvent(
                new MouseEvent("contextmenu", {
                  bubbles: true,
                  cancelable: true,
                  clientX: rect.left + 8,
                  clientY: rect.bottom,
                  button: 2,
                }),
              );
            }}
            aria-label={tr("Открыть задачу: {0}", task.title)}
            onClick={() => onOpen(task.key)}
          >
            {task.status === "done" && <CheckCircle2 size={15} />}
            <b>{task.title}</b>
          </button>
          {task.assignees.length > 0 && <Assignees people={task.assignees} />}
        </div>
        {/* One wrapping row for every label: type, priority, clocks and field stickers. */}
        <div className="task-preview-meta">
          {task.type !== "task" && (
            <span className={`task-type ${task.type}`}>
              {{ task: tr("Задача"), bug: tr("Ошибка"), feature: tr("Улучшение") }[task.type]}
            </span>
          )}
          <BoardPrioritySticker task={task} project={project} />
          <Stickers task={task} project={project} />
        </div>
        {/* The footer keeps one shape: due date on the left, structure counters on the right. */}
        <div className="shell-task-bottom">
          <BoardDueDate task={task} />
          <QuickStickers task={task} project={project} />
          {view === "list" && (
            <label className={`shell-task-status ${task.status}`}>
              <span className="sr-only">
                {tr("Статус задачи")} {task.title}
              </span>
              <select
                aria-label={tr("Статус задачи {0}", task.title)}
                value={task.status}
                disabled={!canChange || !!heldCover}
                onChange={(e) => {
                  const cmd = {
                    taskId: task.id,
                    input: {
                      commandId: crypto.randomUUID(),
                      expectedVersion: task.version,
                      payload: { status: e.target.value as Task["status"] },
                    },
                  };
                  setHeldCover(cmd);
                  cover.mutate(cmd);
                }}
              >
                <option value="todo">{tr("К выполнению")}</option>
                <option value="doing">{tr("В работе")}</option>
                <option value="done">{tr("Готово")}</option>
              </select>
            </label>
          )}
          <TaskStructurePreview
            task={task}
            project={project}
            drafts={structureDrafts}
            setDrafts={setStructureDrafts}
            onOpen={onOpen}
          />
        </div>
      </ContextMenu.Trigger>
      <DropdownMenuContent
        container={host}
        className="shell-board-menu"
        aria-label={tr("Действия задачи {0}", task.title)}
      >
        <DropdownMenuItem onClick={() => onOpen(task.key)}>{tr("Открыть карточку")}</DropdownMenuItem>
        {canEdit && (
          <>
            <DropdownMenuItem onClick={() => setMoveTask(task)}>{tr("Перенести…")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {[null, ...tones].map((t) => (
              <DropdownMenuItem
                key={t ?? "none"}
                disabled={!!heldCover}
                onClick={() => {
                  const cmd = {
                    taskId: task.id,
                    input: {
                      commandId: crypto.randomUUID(),
                      expectedVersion: task.version,
                      payload: { cover: t },
                    },
                  };
                  setHeldCover(cmd);
                  cover.mutate(cmd);
                }}
              >
                {t && <span className={`board-tone ${t}`} aria-hidden="true" />}
                {t ? tr("Обложка · ") + toneNames[t] : tr("Убрать обложку")}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </ContextMenu.Root>
  );
  const drop = (e: DragEvent<HTMLElement>, column: string) => {
    e.preventDefault();
    if (dragged.current) sendMove(dragged.current, column, null);
    dragged.current = null;
  };
  const renderToolbar = (controls?: ReactNode) => (
    <div className="shell-task-toolbar">
      <QueryToolbar
        project={project}
        spec={spec}
        setSpec={setSpec}
        actions={
          <>
            {view !== "calendar" && view !== "list" && (
              <span
                className="query-task-count"
                title={filtered ? tr("Показано задач из общего числа") : undefined}
              >
                {filtered
                  ? tr("{0} из {1}", totalQuery.data?.total ?? "…", b?.taskCount ?? "…")
                  : b
                    ? formatCount(b.taskCount, "task")
                    : "…"}
              </span>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <button
                    ref={toolsOpener}
                    className="board-tools"
                    aria-label={tr("Настройки проекта и задачи")}
                  />
                }
              >
                <MoreHorizontal size={18} />
              </DropdownMenuTrigger>
              <DropdownMenuContent container={host} className="board-tools-menu">
                <DropdownMenuItem onClick={() => setRecoveryRequest((x) => x + 1)}>
                  {tr("Архив и корзина")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setFieldsRequest((x) => x + 1)}>
                  {tr("Поля и стикеры")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setManage("boards")}>
                  {tr("Управление досками")}
                </DropdownMenuItem>
                {project.capabilities.includes("export") && !project.archived && (
                  <DropdownMenuItem onClick={() => setExportOpen(true)}>
                    {tr("Экспорт задач…")}
                  </DropdownMenuItem>
                )}
                {!project.archived && project.capabilities.includes("administer") && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => onArchiveProject(toolsOpener.current)}>
                      {tr("Переместить проект в архив…")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      >
        {controls}
      </QueryToolbar>
    </div>
  );
  return (
    <section className="shell-tasks" aria-label={tr("Задачи проекта {0}", project.name)} ref={host}>
      <ExportPanel
        key={project.id + me}
        kind="project"
        id={project.id}
        title={project.name}
        me={me}
        container={host}
        open={exportOpen}
        onOpenChange={setExportOpen}
      />
      {view !== "calendar" && renderToolbar()}
      {paused && (
        <div className="shell-message" role="status">
          {tr("Открыта вся доска.")}{" "}
          <Button variant="link" size="sm" onClick={clearFocus}>
            {tr("Вернуть фильтры")}
          </Button>
        </div>
      )}
      {focusTask && !found && q.isSuccess && !q.isFetching && (
        <MissingPlacement id={focusTask} boardId={boardId} onOpen={onOpen} onReset={clearFocus} />
      )}
      {(project.archived || b?.archived) && (
        <p className="shell-message">{tr("Доска или проект в архиве: только просмотр.")}</p>
      )}
      {error && (
        <p className="shell-message shell-error" role="alert">
          {error}
        </p>
      )}
      {heldMove && !move.isPending && (
        <Button onClick={() => move.mutate(heldMove)}>{tr("Повторить перенос")}</Button>
      )}
      {heldCover && !cover.isPending && (
        <Button onClick={() => cover.mutate(heldCover)}>{tr("Повторить изменение")}</Button>
      )}
      {q.isPending && (
        <div className="shell-state">
          <p>{tr("Загружаем доску…")}</p>
          <div className="shell-skeleton" />
        </div>
      )}
      {q.isError && (
        <div className="shell-state shell-error" role="alert">
          <p>{tr("Не удалось загрузить доску.")}</p>
          <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
        </div>
      )}
      {filtered && totalQuery.isError && (
        <p role="alert">
          {tr("Не удалось применить фильтры.")}{" "}
          <Button variant="ghost" onClick={() => void totalQuery.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {q.data && !q.isError && view === "board" && (
        <BoardCanvas
          snapshot={q.data}
          project={project}
          activeFilter={filtered ? effectiveSpec : null}
          resultsReady={totalQuery.isSuccess}
        >
          {cols.map((c) => {
            const heading = (stats?: {
              total: number;
              checklistDone: number;
              checklistTotal: number;
              numberTotals?: NumberTotal[] | undefined;
            }) => {
              const total = stats?.checklistTotal ?? 0,
                done = stats?.checklistDone ?? 0,
                pct = total ? Math.round((done / total) * 100) : 0;
              return (
                <div className="board-column-heading">
                  <header>
                    <h2>
                      <span aria-hidden>●</span>
                      {c.name}
                    </h2>
                    <span className="board-column-count" title={stats && formatCount(stats.total, "task")}>
                      {stats?.total ?? "…"}
                    </span>
                    <div className="board-column-actions">
                      {canCreate && (
                        <Button
                          type="button"
                          variant="ghost"
                          className="shell-column-add"
                          aria-label={tr("Добавить задачу")}
                          title={tr("Добавить задачу в колонку «{0}»", c.name)}
                          disabled={c.state !== "todo" && !canChange}
                          onClick={() => openCreate(c.id)}
                        >
                          <Plus size={16} aria-hidden />
                        </Button>
                      )}
                      <button
                        type="button"
                        className="board-column-settings"
                        aria-label={tr("Настроить колонку {0}", c.name)}
                        title={tr("Настроить колонку")}
                        onClick={() => setManage(c.id)}
                      >
                        <MoreHorizontal size={16} aria-hidden />
                      </button>
                    </div>
                  </header>
                  {total > 0 && (
                    <>
                      <div className="board-column-progress">
                        <progress
                          aria-label={tr("Прогресс чек-листов {0}", c.name)}
                          max={total}
                          value={done}
                        />
                        <small>{pct}%</small>
                      </div>
                      <small className="board-progress-caption">
                        {done}/{total} {tr("пунктов")}
                      </small>
                    </>
                  )}
                  <NumberTotals
                    items={stats?.numberTotals}
                    reserve={Boolean(
                      filtered
                        ? totalQuery.data?.numberTotals?.length
                        : q.data?.columns.some((col) => col.numberTotals?.length),
                    )}
                  />
                </div>
              );
            };
            return (
              <section
                key={c.id}
                data-column-id={c.id}
                className={`shell-column ${c.tone}`}
                aria-label={tr("Колонка {0}", c.name)}
                onDragOver={(e) => {
                  if (dragged.current && canEdit) e.preventDefault();
                }}
                onDrop={(e) => drop(e, c.id)}
              >
                {filtered ? (
                  <FilteredColumn
                    key={totalQuery.data?.revision}
                    page={totalQuery.data}
                    project={project}
                    boardId={boardId}
                    columnId={c.id}
                    spec={effectiveSpec}
                    render={render}
                    header={heading}
                  />
                ) : (
                  <>
                    {heading({ ...c.stats, numberTotals: c.numberTotals })}
                    {!c.stats.total && <p className="shell-column-empty">{tr("Задач пока нет")}</p>}
                    <ColumnPage
                      key={b!.version}
                      column={c}
                      boardId={boardId}
                      version={b!.version}
                      render={render}
                    />
                  </>
                )}
              </section>
            );
          })}
          {project.capabilities.includes("manage_structure") && !b?.archived && (
            <Button variant="outline" className="board-new-column" onClick={() => setManage("new")}>
              <Plus size={17} />
              {tr("Новая колонка")}
            </Button>
          )}
        </BoardCanvas>
      )}
      {q.data && !q.isError && view === "list" && (
        <Suspense
          fallback={
            <p className="shell-state" role="status">
              {tr("Открываем список…")}
            </p>
          }
        >
          <TaskTable
            key={JSON.stringify(effectiveSpec)}
            project={project}
            boardId={boardId}
            spec={effectiveSpec}
            draft={draft.table ?? {}}
            onDraftChange={(update) => onDraftChange((cur) => ({ ...cur, table: update(cur.table ?? {}) }))}
            layout={layout}
            setLayout={setLayout}
            onOpen={onOpen}
            structureDrafts={structureDrafts}
            setStructureDrafts={setStructureDrafts}
          />
        </Suspense>
      )}
      {q.data && !q.isError && view === "gantt" && (
        <Suspense
          fallback={
            <p className="shell-state" role="status">
              {tr("Открываем Гантт…")}
            </p>
          }
        >
          <GanttView project={project} boardId={boardId} spec={effectiveSpec} onOpen={onOpen} />
        </Suspense>
      )}
      {q.data && !q.isError && view === "calendar" && (
        <Suspense
          fallback={
            <p className="shell-state" role="status">
              {tr("Открываем календарь…")}
            </p>
          }
        >
          <CalendarView
            key={me + project.id + boardId}
            me={me}
            project={project}
            boardId={boardId}
            spec={effectiveSpec}
            onOpen={onOpen}
            renderToolbar={renderToolbar}
          />
        </Suspense>
      )}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) setCreateDateValid(true);
          setCreateOpen(open);
        }}
      >
        <DialogContent
          container={host}
          className="board-create-dialog"
          closeLabel={tr("Закрыть создание задачи")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Новая задача")}</DialogTitle>
            <DialogDescription>
              {[project.name, b?.name, fromColumn ? createColumn?.name : undefined]
                .filter(Boolean)
                .join(" · ")}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                !canCreate ||
                !draft.title.trim() ||
                !createColumnId ||
                !createDateValid ||
                createSubmitting.current
              )
                return;
              createSubmitting.current = true;
              const commandId = draft.commandId ?? crypto.randomUUID();
              onDraftChange((cur) => ({ ...cur, commandId, columnId: createColumnId }));
              create.mutate({
                commandId,
                payload: {
                  projectId: project.id,
                  boardId,
                  columnId: createColumnId,
                  title: draft.title.trim(),
                  ...draft.properties,
                },
              });
            }}
          >
            <label className="board-create-title">
              {tr("Название задачи")}
              <Input
                ref={input}
                data-task-create-input
                aria-label={tr("Название новой задачи")}
                placeholder={tr("Что нужно сделать?")}
                maxLength={200}
                value={draft.title}
                disabled={createLocked}
                onChange={(e) =>
                  onDraftChange((cur) => ({ ...cur, title: e.target.value, columnId: draft.columnId }))
                }
              />
            </label>
            {(!fromColumn || !createColumn) && (
              <label>
                {tr("Колонка")}
                <select
                  aria-label={tr("Колонка новой задачи")}
                  value={createColumnId ?? ""}
                  disabled={create.isPending || !!draft.commandId}
                  onChange={(e) =>
                    onDraftChange((cur) => ({ ...cur, columnId: e.target.value, commandId: undefined }))
                  }
                >
                  {!createColumn && (
                    <option value={createColumnId ?? ""} disabled>
                      {draft.commandId ? tr("Исходная колонка") : tr("Выберите колонку")}
                    </option>
                  )}
                  {cols.map((c) => (
                    <option disabled={c.state !== "todo" && !canChange} key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="board-create-properties">
              <div className="board-create-assignees">
                <AssigneePicker
                  value={draft.properties?.assigneeIds ?? []}
                  onChange={(assigneeIds) => setProperties({ assigneeIds })}
                  people={people.map((member) => ({ id: member.userId, name: member.name }))}
                  disabled={createLocked || !members.isSuccess}
                />
                {members.isError && (
                  <Button type="button" variant="ghost" onClick={() => void members.refetch()}>
                    {tr("Загрузить исполнителей ещё раз")}
                  </Button>
                )}
              </div>
              <TaskDateField
                label={tr("Срок")}
                value={draft.properties?.dueDate ?? null}
                onChange={setCreateDueDate}
                onValidityChange={setCreateDateValid}
                disabled={createLocked}
              />
              <PriorityPicker
                value={draft.properties?.priority ?? "none"}
                onChange={(priority) => setProperties({ priority })}
                disabled={createLocked}
              />
            </div>
            <Button
              type="submit"
              disabled={
                create.isPending || !canCreate || !createColumnId || !draft.title.trim() || !createDateValid
              }
            >
              {create.isPending ? tr("Добавляем…") : tr("Добавить задачу")}
            </Button>
            {error && <p role="alert">{error}</p>}
          </form>
        </DialogContent>
      </Dialog>
      <TaskRecovery
        project={project}
        onOpen={onOpen}
        requestOpen={recoveryRequest}
        returnFocus={toolsOpener}
      />
      <FieldSettings project={project} requestOpen={fieldsRequest} returnFocus={toolsOpener} />
      <BoardManagement
        project={project}
        boards={boards}
        selected={boardId}
        onSelect={onBoardSelect}
        open={manage !== null}
        focusColumn={manage === "boards" ? null : manage}
        onOpenChange={(open) => {
          if (!open) setManage(null);
        }}
      />
      {moveTask && (
        <MoveTaskDialog
          key={moveTask.id}
          task={moveTask}
          project={project}
          boards={boards}
          onClose={() => setMoveTask(null)}
        />
      )}
    </section>
  );
}
