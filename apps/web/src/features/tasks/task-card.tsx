import { tr } from "@polka/ui/locale";
import { TaskClockPanel } from "./systemstickers/index.js";
import { TaskEstimate } from "../time/estimates/index.js";
import { MilestoneReview } from "../planning/milestone-review.js";
import { TaskWorkTimer } from "../time/timetrack/task-work-timer.js";
import { MoveTaskDialog } from "../views/board/move.js";
import { TimePanel } from "../time/timetrack/index.js";
import { lazy, Suspense, useState, useRef, useEffect, type Dispatch, type SetStateAction } from "react";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import {
  RichDocumentSchema,
  type Project,
  type TaskCard,
  type UpdateTask,
  type FieldValue,
} from "@polka/contracts";
import { ArrowRightLeft, Link2 } from "lucide-react";
import { ApiError } from "@polka/api-client";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { hasCardEdits, publishTask, useTaskOnline, type CardDrafts } from "./task-autosave.js";
import { AssigneePicker, PriorityPicker, TaskDateField } from "./task-pickers.js";
import "./task-card.css";
const Description = lazy(() => import("@polka/editor").then((m) => ({ default: m.TaskDescriptionEditor })));
// Schema validation precedes the JSON wire clone: recursive Zod optional fields allow undefined, while generated SDK fields describe JSON only.
type Edit = UpdateTask["payload"];
import { TaskLinksPanel } from "./links.js";
const types = {
  get task() {
    return tr("Задача");
  },
  get bug() {
    return tr("Ошибка");
  },
  get feature() {
    return tr("Улучшение");
  },
};
import { Checklist, TaskTree, type StructureDrafts } from "./structure.js";
import { TaskHistory, TaskLifecycleControl } from "./history.js";
import { TaskAttachments } from "../files/upload/index.js";
import { TaskChat } from "../messages/chat/index.js";
import { NotificationMuteToggle } from "../notifications/notify/index.js";
import { FavoriteButton, MarkRecent } from "../inbox/personal.js";
import { FieldEditors } from "./fields.js";
const priorities = {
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
const statuses = {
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
export function TaskCardPanel({
  taskRef,
  validRef,
  query,
  projects,
  me,
  drafts,
  setDrafts,
  onProject,
  onOpen,
  structureDrafts,
  setStructureDrafts,
  onDismiss,
  onBoard,
}: {
  onDismiss: () => void;
  onBoard: (project: string, id: string) => void;
  taskRef: string;
  validRef: boolean;
  query: UseQueryResult<TaskCard>;
  projects: Project[];
  me: string;
  drafts: CardDrafts;
  setDrafts: Dispatch<SetStateAction<CardDrafts>>;
  onProject: (id: string) => void;
  onOpen: (ref: string) => void;
  structureDrafts: StructureDrafts;
  setStructureDrafts: Dispatch<SetStateAction<StructureDrafts>>;
}) {
  const cache = useQueryClient();
  const online = useTaskOnline();
  const [tab, setTab] = useState<"context" | "chat">("context");
  const [error, setError] = useState("");
  const [moveOpen, setMoveOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [linkNotice, setLinkNotice] = useState("");
  const followingCommands = useRef(new Map<string, string>());
  const card = query.data;
  const project = projects.find((p) => p.id === card?.projectId);
  const columns = useQuery({
    queryKey: ["board-columns", card?.boardId],
    queryFn: () => client.boardColumns(card!.boardId!),
    enabled: Boolean(card?.boardId && project),
  });
  const members = useQuery({
    queryKey: ["members", card?.projectId ?? ""],
    queryFn: () => client.members(card!.projectId),
    enabled: Boolean(card && project),
  });
  useEffect(() => {
    if (project) onProject(project.id);
  }, [project?.id, onProject]);
  useEffect(() => {
    // Opening a child keeps the current board; board changes remain explicit.
    if (card?.boardId && !card.parentId) onBoard(card.projectId, card.boardId);
  }, [card?.boardId, card?.projectId, card?.parentId, onBoard]);
  const draftKey = card?.id ?? taskRef;
  const draft = drafts[draftKey] ?? { edits: {} };
  const canEdit =
    (project?.capabilities.includes("edit_fields") ?? false) &&
    !project?.archived &&
    !card?.archived &&
    !card?.deleted &&
    !card?.boardArchived;
  const canStatus =
    (project?.capabilities.includes("change_status") ?? false) &&
    !project?.archived &&
    !card?.archived &&
    !card?.deleted &&
    !card?.boardArchived;
  const follow = useMutation({
    mutationFn: ({ userId, following }: { userId: string; following: boolean }) => {
      const key = `${userId}:${following}`;
      const commandId = followingCommands.current.get(key) ?? crypto.randomUUID();
      followingCommands.current.set(key, commandId);
      return client.followTask(card!.id, { commandId, payload: { userId, following } });
    },
    onSuccess: (updated, input) => {
      followingCommands.current.delete(`${input.userId}:${input.following}`);
      publishTask(cache, updated);
      setError("");
      setNotice(tr("Наблюдатели обновлены"));
    },
    onError: (e) => setError(explain(e, tr("Не удалось изменить наблюдателей. Повторите попытку."))),
  });
  const edit = (change: Edit) => {
    setDrafts((current) => ({
      ...current,
      [draftKey]: {
        ...(current[draftKey] ?? { edits: {} }),
        assigneesBlocked: change.assigneeIds ? false : current[draftKey]?.assigneesBlocked,
        issue: current[draftKey]?.issue?.retryable ? current[draftKey]?.issue : undefined,
        baseVersion: current[draftKey]?.baseVersion ?? card?.version,
        edits: { ...(current[draftKey]?.edits ?? {}), ...change },
      },
    }));
    setNotice("");
  };
  const editDateInput = (key: "startDate" | "dueDate", raw: string | null) => {
    setDrafts((current) => {
      const held = current[draftKey] ?? { edits: {} };
      if ((held.dateInput?.[key] ?? null) === raw) return current;
      const dateInput = { ...held.dateInput };
      if (raw === null) delete dateInput[key];
      else dateInput[key] = raw;
      const next = {
        ...held,
        dateInput: Object.keys(dateInput).length ? dateInput : undefined,
        baseVersion: held.baseVersion ?? card?.version,
      };
      if (!hasCardEdits(next)) next.baseVersion = undefined;
      return { ...current, [draftKey]: next };
    });
  };
  // F-011: a field value joins the same draft and is saved with the rest of the card.
  const editField = (fieldId: string, fieldValue: FieldValue | null) => {
    setDrafts((current) => {
      const held = current[draftKey] ?? { edits: {} };
      return {
        ...current,
        [draftKey]: {
          ...held,
          issue: held.issue?.retryable ? held.issue : undefined,
          baseVersion: held.baseVersion ?? card?.version,
          edits: { ...held.edits, fields: { ...(held.edits.fields ?? {}), [fieldId]: fieldValue } },
        },
      };
    });
    setNotice("");
  };
  if (!validRef) return <p role="alert">{tr("Задача не найдена. Проверьте ссылку.")}</p>;
  if (query.isPending) return <p aria-live="polite">{tr("Загружаем карточку…")}</p>;
  if (
    !card ||
    (query.isError && query.error instanceof ApiError && [401, 403, 404].includes(query.error.status))
  )
    return (
      <div role="alert">
        <p>{explain(query.error, tr("Карточка недоступна. Проверьте подключение и повторите."))}</p>
        <Button onClick={() => void query.refetch()}>{tr("Повторить")}</Button>
      </div>
    );
  if (!project) return <p role="alert">{tr("Проект недоступен. Откройте полку заново.")}</p>;
  const busy = follow.isPending;
  const value = <K extends keyof Edit>(key: K) =>
    draft.edits[key] !== undefined ? draft.edits[key] : card[key as keyof TaskCard];
  const assigneeIds = draft.edits.assigneeIds ?? card.assignees.map((a) => a.id);
  const eligible =
    members.data?.filter((m) => m.active && (m.role === "manager" || m.role === "member")) ?? [];
  const myselfFollowing = card.followers.some((p) => p.id === me);
  const hasEdits = hasCardEdits(draft);
  const canSave = Object.keys(draft.edits).some((key) => (key === "status" ? canStatus : canEdit));
  return (
    <div className="task-card-panel" data-testid="task-card-panel">
      <MarkRecent me={me} kind="task" id={card.id} />
      <header className="task-card-meta">
        <FavoriteButton key={card.id} me={me} kind="task" id={card.id} />
        <span>
          {card.key} · {project.name}
        </span>
        {!project.archived && !card.deleted && (
          <NotificationMuteToggle key={card.id} me={me} projectId={project.id} taskId={card.id} />
        )}
        <Button
          variant="ghost"
          size="icon"
          aria-label={tr("Ссылка на задачу")}
          title={tr("Скопировать ссылку на задачу")}
          onClick={async () => {
            const url = `${location.origin}/?task=${encodeURIComponent(card.key)}`;
            try {
              await navigator.clipboard.writeText(url);
              setLinkNotice(tr("Ссылка скопирована"));
            } catch {
              setLinkNotice(url);
            }
          }}
        >
          <Link2 size={16} aria-hidden="true" />
        </Button>
      </header>
      {tab === "chat" && <h2 className="chat-task-title">{card.title}</h2>}
      <div className="task-card-navigation">
        <div className="task-card-tabs" aria-label={tr("Разделы карточки")}>
          <Button variant="ghost" aria-pressed={tab === "context"} onClick={() => setTab("context")}>
            {tr("Контекст")}
          </Button>
          <Button variant="ghost" aria-pressed={tab === "chat"} onClick={() => setTab("chat")}>
            {tr("Обсуждение")}
          </Button>
        </div>
        <TaskWorkTimer key={card.id} taskId={card.id} me={me} canEdit={canEdit} onOpen={onOpen} />
      </div>
      <div className="task-card-scroll">
        {tab === "chat" && (
          <TaskChat
            key={`${me}:${card.id}`}
            taskId={card.id}
            project={project}
            me={me}
            writable={!project.archived && !card.archived && !card.deleted && !card.boardArchived}
          />
        )}
        <div className="task-card-context" hidden={tab !== "context"}>
          {linkNotice && (
            <p className="task-card-notice" role="status">
              {linkNotice}
            </p>
          )}
          {(draft.issue || error) && (
            <p className="task-card-error" role="alert">
              {draft.issue?.message ?? error}
            </p>
          )}
          {draft.conflict && (
            <div className="task-card-conflict">
              <p role="alert">
                {tr(
                  "Задачу изменил другой участник. Ваш ввод сохранён. Сверьте значения перед применением черновика.",
                )}
              </p>
              <p>
                {tr("Данные на сервере · версия")} {card.version}
              </p>
              <ul className="task-server-values">
                {draft.edits.status !== undefined && (
                  <li>
                    {tr("Статус ·")} {statuses[card.status]}
                  </li>
                )}
                {draft.edits.type !== undefined && (
                  <li>
                    {tr("Тип ·")} {types[card.type]}
                  </li>
                )}
                {draft.edits.priority !== undefined && (
                  <li>
                    {tr("Приоритет ·")} {priorities[card.priority]}
                  </li>
                )}
                {draft.edits.dueDate !== undefined && (
                  <li>
                    {tr("Срок ·")} {card.dueDate ?? tr("не задан")}
                  </li>
                )}
                {draft.edits.startDate !== undefined && (
                  <li>
                    {tr("Начало ·")} {card.startDate ?? tr("не задано")}
                  </li>
                )}
                {draft.edits.assigneeIds && (
                  <li>
                    {tr("Исполнители ·")}{" "}
                    {card.assignees.map((person) => person.name).join(", ") || tr("не назначены")}
                  </li>
                )}
                {draft.edits.milestone !== undefined && (
                  <li>
                    {tr("Веха ·")} {card.milestone ? tr("да") : tr("нет")}
                  </li>
                )}
                {draft.edits.completionPolicy !== undefined && (
                  <li>
                    {tr("Завершение родителя ·")}{" "}
                    {card.completionPolicy === "allow_open"
                      ? tr("оставить работу открытой")
                      : tr("после завершения всей работы")}
                  </li>
                )}
              </ul>
              {draft.edits.fields && (
                <details>
                  <summary>{tr("Сохранённые значения стикеров")}</summary>
                  <FieldEditors
                    project={project}
                    card={card}
                    edits={undefined}
                    disabled
                    onChange={() => {}}
                    people={eligible.map((m) => ({ id: m.userId, name: m.name }))}
                  />
                </details>
              )}
              {draft.edits.title !== undefined && (
                <p>
                  <strong>{tr("Название на сервере")}</strong> · {card.title}
                </p>
              )}
              {draft.edits.description !== undefined && (
                <section aria-label={tr("Сохранённое описание")}>
                  <h3>{tr("Описание на сервере")}</h3>
                  {card.description ? (
                    <Suspense fallback={<p>{tr("Открываем описание…")}</p>}>
                      <Description content={card.description} editable={false} onChange={() => {}} />
                    </Suspense>
                  ) : (
                    <p>{tr("Описание пусто")}</p>
                  )}
                </section>
              )}
              <Button
                disabled={
                  busy || query.isFetching || query.isError || !canSave || card.version === draft.baseVersion
                }
                onClick={() => {
                  setDrafts((current) => ({
                    ...current,
                    [draftKey]: {
                      ...current[draftKey]!,
                      baseVersion: card.version,
                      conflict: false,
                      issue: undefined,
                      pending: undefined,
                    },
                  }));
                  setError("");
                }}
              >
                {tr("Применить мои изменения к новой версии")}
              </Button>
              <Button
                variant="ghost"
                onClick={() =>
                  setDrafts((current) => ({
                    ...current,
                    [draftKey]: {
                      edits: {},
                      links: current[draftKey]?.links,
                      lifecycle: current[draftKey]?.lifecycle,
                    },
                  }))
                }
              >
                {tr("Оставить версию сервера")}
              </Button>
              {query.isError && (
                <Button variant="outline" onClick={() => void query.refetch()}>
                  {tr("Обновить данные задачи")}
                </Button>
              )}
            </div>
          )}
          <label className="task-card-title">
            <span className="sr-only">{tr("Название")}</span>
            <textarea
              rows={2}
              aria-label={tr("Название задачи")}
              value={String(value("title"))}
              maxLength={200}
              disabled={!canEdit || busy}
              onChange={(e) => edit({ title: e.target.value })}
            />
          </label>
          <section aria-label={tr("Описание")}>
            <h3>{tr("Описание")}</h3>
            {draft.invalidDescription && (
              <p role="alert" className="task-card-error">
                {tr(
                  "Описание слишком большое или содержит неподдерживаемое форматирование. Ввод сохранён в черновике; исправьте его перед сохранением.",
                )}
              </p>
            )}
            <Suspense fallback={<p>{tr("Открываем редактор…")}</p>}>
              <Description
                content={
                  draft.descriptionInput !== undefined
                    ? draft.descriptionInput
                    : draft.edits.description !== undefined
                      ? draft.edits.description
                      : card.description
                }
                editable={canEdit && !busy}
                onChange={(json) => {
                  const parsed =
                    json === null
                      ? { success: true as const, data: null }
                      : RichDocumentSchema.safeParse(json);
                  setDrafts((current) => ({
                    ...current,
                    [draftKey]: {
                      ...(current[draftKey] ?? { edits: {} }),
                      issue: current[draftKey]?.issue?.retryable ? current[draftKey]?.issue : undefined,
                      baseVersion: current[draftKey]?.baseVersion ?? card.version,
                      edits: parsed.success
                        ? { ...(current[draftKey]?.edits ?? {}), description: parsed.data }
                        : (current[draftKey]?.edits ?? {}),
                      descriptionInput: json,
                      invalidDescription: !parsed.success,
                    },
                  }));
                  setNotice("");
                  if (parsed.success) setError("");
                }}
              />
            </Suspense>
          </section>
          <div className="task-card-fields">
            <label>
              {tr("Статус")}
              <select
                aria-label={tr("Статус в карточке")}
                value={String(value("status"))}
                disabled={!canStatus || busy}
                onChange={(e) => edit({ status: e.target.value as TaskCard["status"] })}
              >
                {Object.entries(statuses).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {card.boardId && card.columnId && (
              <div className="task-card-column">
                <span>{tr("Колонка доски")}</span>
                {canEdit ? (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={tr("Перенести задачу в другую колонку")}
                    title={hasEdits ? tr("Завершите сохранение изменений карточки") : tr("Перенести задачу")}
                    disabled={busy || hasEdits || !online}
                    onClick={() => setMoveOpen(true)}
                  >
                    <span>
                      {columns.data?.find((c) => c.id === card.columnId)?.name ?? tr("Выбрать колонку")}
                    </span>
                    <ArrowRightLeft size={14} aria-hidden />
                  </Button>
                ) : (
                  <strong>{columns.data?.find((c) => c.id === card.columnId)?.name ?? "—"}</strong>
                )}
              </div>
            )}
            <label>
              {tr("Тип")}
              <select
                aria-label={tr("Тип")}
                value={String(value("type"))}
                disabled={!canEdit || busy}
                onChange={(e) => edit({ type: e.target.value as TaskCard["type"] })}
              >
                {Object.entries(types).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <PriorityPicker
              label={tr("Приоритет")}
              value={draft.edits.priority ?? card.priority}
              disabled={!canEdit}
              onChange={(priority) => edit({ priority })}
            />
            <TaskDateField
              label={tr("Начало задачи")}
              calendarButtonLabel={tr("Календарь начала")}
              initialDraft={draft.dateInput?.startDate}
              onDraftChange={(raw) => editDateInput("startDate", raw)}
              value={draft.edits.startDate === undefined ? (card.startDate ?? null) : draft.edits.startDate}
              disabled={!canEdit}
              min="2000-01-01"
              max="2199-12-31"
              onChange={(startDate) => edit({ startDate })}
            />
            <TaskDateField
              label={tr("Срок задачи")}
              initialDraft={draft.dateInput?.dueDate}
              onDraftChange={(raw) => editDateInput("dueDate", raw)}
              value={draft.edits.dueDate === undefined ? (card.dueDate ?? null) : draft.edits.dueDate}
              disabled={!canEdit}
              min="2000-01-01"
              max="2199-12-31"
              onChange={(dueDate) => edit({ dueDate })}
            />
          </div>
          <section>
            <AssigneePicker
              label={tr("Исполнители")}
              disabled={!canEdit || !members.isSuccess}
              value={assigneeIds}
              onChange={(ids) => edit({ assigneeIds: ids })}
              people={[
                ...eligible.map((member) => ({ id: member.userId, name: member.name })),
                ...card.assignees
                  .filter((person) => !eligible.some((member) => member.userId === person.id))
                  .map((person) => ({ ...person, inactive: true })),
              ]}
            />
            {draft.assigneesBlocked && (
              <div role="alert" className="task-card-error">
                {tr("Участник больше недоступен. Измените состав исполнителей.")}
                <Button
                  variant="ghost"
                  onClick={() => edit({ assigneeIds: card.assignees.map((person) => person.id) })}
                >
                  {tr("Вернуть прежний состав")}
                </Button>
              </div>
            )}
            {members.isPending && <p>{tr("Загружаем участников…")}</p>}
            {members.isError && (
              <p role="alert">
                {tr("Не удалось загрузить участников.")}{" "}
                <Button onClick={() => void members.refetch()}>{tr("Повторить")}</Button>
              </p>
            )}
          </section>
          {card.milestone && (
            <MilestoneReview
              key={card.id}
              taskId={card.id}
              canDecide={project.role === "manager" && canEdit}
            />
          )}
          <Checklist task={card} project={project} drafts={structureDrafts} setDrafts={setStructureDrafts} />
          <TaskTree
            task={card}
            project={project}
            drafts={structureDrafts}
            setDrafts={setStructureDrafts}
            onOpen={onOpen}
          />
          <TaskLinksPanel
            card={card}
            projects={projects}
            canEdit={canEdit && !busy}
            draft={draft.links}
            onOpen={onOpen}
            onDraft={(links) =>
              setDrafts((current) => ({
                ...current,
                [draftKey]: { ...(current[draftKey] ?? { edits: {} }), links },
              }))
            }
          />
          <FieldEditors
            project={project}
            card={card}
            edits={draft.edits.fields}
            onChange={editField}
            disabled={!canEdit || busy}
            people={eligible.map((m) => ({ id: m.userId, name: m.name }))}
          />
          <section>
            <div className="task-card-section-heading">
              <h3>{tr("Наблюдатели")}</h3>
              <Button
                variant="outline"
                disabled={busy || project.archived}
                onClick={() => follow.mutate({ userId: me, following: !myselfFollowing })}
              >
                {myselfFollowing ? tr("Не следить") : tr("Следить")}
              </Button>
            </div>
            <p className="task-observers-help">
              {tr(
                "Получают уведомления об изменениях и обсуждении. Наблюдение не расширяет доступ к задаче.",
              )}
            </p>
            <ul className="task-card-followers">
              {card.followers.map((p) => (
                <li key={p.id}>
                  {p.name}
                  {!p.active && tr(" · не в проекте")}
                  {canEdit && (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      aria-label={tr("Убрать наблюдателя {0}", p.name)}
                      onClick={() => follow.mutate({ userId: p.id, following: false })}
                    >
                      {tr("Убрать")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && (
              <label>
                {tr("Добавить наблюдателя")}
                <select
                  aria-label={tr("Добавить наблюдателя")}
                  value=""
                  disabled={busy || !members.isSuccess}
                  onChange={(e) => {
                    if (e.target.value) follow.mutate({ userId: e.target.value, following: true });
                  }}
                >
                  <option value="">{tr("Выберите участника")}</option>
                  {eligible
                    .filter((m) => !card.followers.some((p) => p.id === m.userId))
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </section>
          <TaskAttachments
            key={`${me}:${card.id}`}
            me={me}
            taskId={card.id}
            project={project}
            writable={!project.archived && !card.archived && !card.deleted && !card.boardArchived}
          />
          <details className="task-card-disclosure">
            <summary>{tr("План и время")}</summary>
            <div className="task-card-disclosure-content">
              <TaskClockPanel key={"clocks:" + card.id} card={card} canEdit={canEdit && !busy} />
              <TaskEstimate key={"estimate:" + card.id} card={card} canEdit={canEdit && !busy} />
              <TimePanel key={card.id + ":" + me} card={card} me={me} canEdit={canEdit && !busy} />
            </div>
          </details>
          <details className="task-card-disclosure task-settings">
            <summary>{tr("Настройки и история")}</summary>
            <div className="task-settings-content">
              <section className="task-setting-group" aria-label={tr("Настройки задачи")}>
                <h3>{tr("Настройки задачи")}</h3>
                <label className="task-milestone">
                  <input
                    type="checkbox"
                    aria-label={tr("Веха задачи")}
                    checked={Boolean(value("milestone"))}
                    disabled={!canEdit || busy}
                    onChange={(e) => edit({ milestone: e.target.checked })}
                  />{" "}
                  {tr("Веха · один день")}
                </label>
                <label>
                  {tr("Завершение родителя")}
                  <select
                    aria-label={tr("Политика завершения родителя")}
                    value={String(value("completionPolicy") ?? "block")}
                    disabled={!canEdit || busy}
                    onChange={(e) => edit({ completionPolicy: e.target.value as "block" | "allow_open" })}
                  >
                    <option value="block">{tr("Только после завершения всей работы")}</option>
                    <option value="allow_open">{tr("Оставить работу открытой")}</option>
                  </select>
                </label>
              </section>
              <section className="task-setting-group" aria-label={tr("История задачи")}>
                <TaskHistory id={card.id} />
              </section>
              <section
                className="task-setting-group task-settings-actions"
                aria-label={tr("Архив и удаление")}
              >
                <h3>{tr("Архив и удаление")}</h3>
                <TaskLifecycleControl
                  card={card}
                  project={project}
                  pending={draft.lifecycle}
                  onDismiss={onDismiss}
                  onPending={(lifecycle) =>
                    setDrafts((current) => ({
                      ...current,
                      [draftKey]: { ...(current[draftKey] ?? { edits: {} }), lifecycle },
                    }))
                  }
                />
              </section>
            </div>
          </details>
        </div>
      </div>
      {moveOpen && canEdit && (
        <MoveTaskDialog
          task={card}
          project={project}

          onClose={() => setMoveOpen(false)}
        />
      )}
      {(hasEdits || notice || draft.saved) && (
        <footer className="task-card-footer" aria-label={tr("Автосохранение")}>
          <span role="status" aria-live="polite">
            {hasEdits
              ? !online
                ? tr("Нет сети. Изменения в черновике.")
                : draft.conflict
                  ? tr("Конфликт версий")
                  : draft.assigneesBlocked
                    ? tr("Проверьте исполнителей")
                    : draft.issue || draft.invalidDescription || draft.dateInput
                      ? tr("Не сохранено")
                      : draft.pending
                        ? tr("Сохраняем…")
                        : !canSave
                          ? tr("Нет прав на сохранение этих изменений")
                          : tr("Ожидает сохранения…")
              : notice || tr("Изменения сохранены")}
          </span>
          {online && draft.issue?.retryable && (
            <Button
              variant="ghost"
              onClick={() =>
                setDrafts((current) => ({
                  ...current,
                  [draftKey]: { ...current[draftKey]!, issue: undefined },
                }))
              }
            >
              {tr("Повторить сохранение")}
            </Button>
          )}
        </footer>
      )}
    </div>
  );
}
