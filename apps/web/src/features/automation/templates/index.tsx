import { tr } from "@polka/ui/locale";
import { ProjectRecurrences } from "../recurrences/index.js";
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import {
  WorkTemplateSaveSchema,
  WorkTemplateUpdateSchema,
  WorkTemplateApplySchema,
  type Project,
  type TaskCard,
  type WorkTemplateSave,
  type WorkTemplateUpdate,
  type WorkTemplateApply,
  type WorkTemplate,
  type WorkTemplateResult,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import "./templates.css";
export function SaveWorkTemplateButton({ project, task }: { project: Project; task?: TaskCard }) {
  const [open, setOpen] = useState(false),
    host = useRef<HTMLSpanElement>(null),
    opener = useRef<HTMLButtonElement>(null);
  if (!project.capabilities.includes("export") || !project.capabilities.includes("create")) return null;
  return (
    <span ref={host}>
      <Button ref={opener} type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {task ? tr("Сохранить задачу как шаблон") : tr("Сохранить проект как шаблон")}
      </Button>
      {open && (
        <SaveWorkTemplate
          project={project}
          task={task}
          container={host.current}
          opener={opener}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
function SaveWorkTemplate({
  project,
  task,
  onClose,
  container,
  opener,
}: {
  container: HTMLElement | null;
  opener: React.RefObject<HTMLButtonElement | null>;
  project: Project;
  task: TaskCard | undefined;
  onClose: () => void;
}) {
  const cache = useQueryClient(),
    [name, setName] = useState(task?.title ?? project.name),
    [invalid, setInvalid] = useState("");
  const save = useCommand<WorkTemplateSave>(
    (v) => client.saveWorkTemplate(project.id, v),
    () => {
      void cache.invalidateQueries({ queryKey: ["work-templates"] });
      onClose();
    },
    () => void cache.invalidateQueries({ queryKey: ["task-card", task?.id] }),
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !save.frozen) onClose();
      }}
    >
      <DialogContent container={container} finalFocus={opener}>
        <DialogHeader>
          <DialogTitle>{task ? tr("Сохранить шаблон задачи") : tr("Сохранить шаблон проекта")}</DialogTitle>
          <DialogDescription>
            {tr("Сохраняем структуру для повторного использования. До 100 задач.")}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = WorkTemplateSaveSchema.safeParse({
              commandId: crypto.randomUUID(),
              expectedSourceVersion: task?.version ?? project.version,
              payload: { name, ...(task ? { sourceTaskId: task.id } : {}) },
            });
            if (!parsed.success) {
              setInvalid(tr("Укажите имя от 1 до 100 символов"));
              return;
            }
            setInvalid("");
            save.submit(parsed.data);
          }}
        >
          <label>
            {tr("Имя шаблона")}
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={save.frozen}
              maxLength={100}
            />
          </label>
          <p>
            {tr(
              "Задачи и чек-листы начнутся заново. Исполнители, переписка, файлы, архив, документы и данные времени не копируются.",
            )}
          </p>
          {(save.isError || invalid) && (
            <p role="alert">
              {invalid ||
                explain(
                  save.error,
                  tr(
                    "Не удалось сохранить. Если исходная задача изменилась, обновите её и повторно откройте сохранение.",
                  ),
                )}
            </p>
          )}
          <Button type="submit" disabled={save.frozen}>
            {save.isPending ? tr("Сохраняем…") : tr("Сохранить шаблон")}
          </Button>
          {save.isError && save.frozen && (
            <Button type="button" onClick={() => save.submit({} as WorkTemplateSave)}>
              {tr("Повторить ту же команду")}
            </Button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
export function ProjectWorkTemplates({
  project,
  projects,
  onProject,
  onOpenTask,
}: {
  project: Project;
  projects: Project[];
  onProject: (id: string) => void;
  onOpenTask: (id: string) => void;
}) {
  const host = useRef<HTMLElement>(null);
  const [sourceId, setSourceId] = useState(project.id),
    [selected, setSelected] = useState<{ id: string; revisionId: string } | null>(null),
    [notice, setNotice] = useState(""),
    [mode, setMode] = useState<"templates" | "recurrences">("templates");
  const q = useInfiniteQuery({
    queryKey: ["work-templates", sourceId],
    queryFn: ({ pageParam }) => client.workTemplates(sourceId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return (
    <section ref={host} className="work-templates" aria-label={tr("Шаблоны работ")}>
      <div className="work-template-actions work-template-switch" aria-label={tr("Раздел шаблонов")}>
        <Button
          variant={mode === "templates" ? "secondary" : "ghost"}
          aria-pressed={mode === "templates"}
          onClick={() => setMode("templates")}
        >
          {tr("Готовые шаблоны")}
        </Button>
        <Button
          variant={mode === "recurrences" ? "secondary" : "ghost"}
          aria-pressed={mode === "recurrences"}
          onClick={() => {
            setSelected(null);
            setMode("recurrences");
          }}
        >
          {tr("Повторения")}
        </Button>
      </div>
      {mode === "recurrences" ? (
        <ProjectRecurrences project={project} projects={projects} onOpenTask={onOpenTask} />
      ) : (
        <>
          <header>
            <div>
              <h2>{tr("Шаблоны")}</h2>
              <p>{tr("Повторяйте структуру работы, сохраняя независимость новых задач.")}</p>
            </div>
            <SaveWorkTemplateButton project={project} />
          </header>
          <label>
            {tr("Проект-источник")}
            <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
              {projects
                .filter((p) => !p.archived)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          {notice && <p role="status">{notice}</p>}
          {q.isPending ? (
            <p role="status">{tr("Загружаем шаблоны…")}</p>
          ) : q.isError ? (
            <p role="alert">
              {explain(q.error, tr("Шаблоны недоступны"))}{" "}
              <Button variant="outline" onClick={() => void q.refetch()}>
                {tr("Повторить")}
              </Button>
            </p>
          ) : (
            <>
              <div className="work-template-grid">
                {q.data.pages
                  .flatMap((p) => p.templates)
                  .map((t) => (
                    <article key={t.id}>
                      <span>
                        {t.kind === "project" ? tr("Проект") : tr("Задача")}
                        {t.archived ? tr(" · Архив") : ""}
                      </span>
                      <h3>{t.name}</h3>
                      <p>
                        {t.taskCount} {tr("задач · сохранённый шаблон")}
                      </p>
                      <Button
                        variant="outline"
                        onClick={() => setSelected({ id: t.id, revisionId: t.revisionId })}
                      >
                        {tr("Состав и применение")}
                      </Button>
                    </article>
                  ))}
              </div>
              {q.data.pages.every((p) => p.templates.length === 0) && (
                <p>{tr("Шаблонов пока нет. Сохраните задачу в её карточке или проект кнопкой выше.")}</p>
              )}
              {q.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={q.isFetchingNextPage}
                  onClick={() => void q.fetchNextPage()}
                >
                  {tr("Ещё шаблоны")}
                </Button>
              )}
            </>
          )}
          {selected && (
            <TemplateDetail
              key={selected.id + selected.revisionId}
              id={selected.id}
              revisionId={selected.revisionId}
              project={project}
              container={host.current}
              onClose={() => setSelected(null)}
              onApplied={(r) => {
                setNotice(tr("Создано задач: {0}", r.taskIds.length));
                setSelected(null);
                onProject(r.projectId);
                if (r.rootTaskIds[0]) onOpenTask(r.rootTaskIds[0]);
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
function TemplateDetail({
  id,
  revisionId,
  project,
  onClose,
  onApplied,
  container,
}: {
  container: HTMLElement | null;
  id: string;
  revisionId: string;
  project: Project;
  onClose: () => void;
  onApplied: (r: WorkTemplateResult) => void;
}) {
  const [held, setHeld] = useState(false),
    cache = useQueryClient(),
    host = useRef<HTMLDivElement>(null),
    q = useQuery({
      queryKey: ["work-template", id, revisionId],
      queryFn: () => client.workTemplate(id, revisionId),
    });
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !held) onClose();
      }}
    >
      <DialogContent container={container} ref={host} className="work-template-dialog">
        <DialogHeader>
          <DialogTitle>{q.data?.name ?? tr("Шаблон")}</DialogTitle>
          <DialogDescription>
            {tr("Вы просматриваете сохранённый состав. Новая работа создаётся отдельно от источника.")}
          </DialogDescription>
        </DialogHeader>
        {q.isPending ? (
          <p role="status">{tr("Загружаем состав…")}</p>
        ) : q.isError ? (
          <p role="alert">
            {explain(q.error, tr("Шаблон недоступен"))}{" "}
            <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
          </p>
        ) : (
          <TemplateEditor
            initial={q.data}
            current={q.data}
            project={project}
            refresh={() => {
              void cache.invalidateQueries({ queryKey: ["work-template", id] });
              void cache.invalidateQueries({ queryKey: ["work-templates"] });
            }}
            onHeld={setHeld}
            onApplied={onApplied}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
function TemplateEditor({
  initial,
  current,
  project,
  refresh,
  onApplied,
  onHeld,
}: {
  initial: WorkTemplate;
  current: WorkTemplate;
  project: Project;
  refresh: () => void;
  onApplied: (r: WorkTemplateResult) => void;
  onHeld: (held: boolean) => void;
}) {
  const cache = useQueryClient(),
    [name, setName] = useState(initial.name),
    [base, setBase] = useState(initial.version),
    [offset, setOffset] = useState("0"),
    [projectName, setProjectName] = useState(initial.name + tr(" — новый")),
    [boardId, setBoardId] = useState(""),
    [invalid, setInvalid] = useState("");
  const boards = useQuery({ queryKey: ["boards", project.id], queryFn: () => client.boards(project.id) });
  const update = useCommand<WorkTemplateUpdate>(
    (v) => client.updateWorkTemplate(initial.id, v),
    () => {
      refresh();
      setBase(base + 1);
    },
    refresh,
  );
  const apply = useCommand<WorkTemplateApply>(
    (v) => client.applyWorkTemplate(initial.id, v),
    (v) => {
      for (const key of ["projects", "board", "boards", "task-query", "work-templates", "task-card"])
        void cache.invalidateQueries({ queryKey: [key] });
      onApplied(v as WorkTemplateResult);
    },
    refresh,
  );
  const frozen = update.frozen || apply.frozen;
  useEffect(() => onHeld(frozen), [frozen, onHeld]);
  function change(payload: WorkTemplateUpdate["payload"]) {
    const p = WorkTemplateUpdateSchema.safeParse({
      commandId: crypto.randomUUID(),
      expectedVersion: base,
      payload,
    });
    if (!p.success) {
      setInvalid(tr("Проверьте имя шаблона"));
      return;
    }
    setInvalid("");
    update.submit(p.data);
  }
  return (
    <div className="work-template-editor">
      <p>
        <strong>{initial.snapshot.tasks.length}</strong> {tr("задач ·")}{" "}
        <strong>{initial.snapshot.boards.length}</strong> {tr("досок ·")}{" "}
        <strong>{initial.snapshot.fields.length}</strong> {tr("полей ·")}{" "}
        <strong>{initial.snapshot.links.length}</strong> {tr("внутренних связей")}
      </p>
      <details>
        <summary>{tr("Что не переносится")}</summary>
        <ul>
          {initial.snapshot.omitted.map((s) => (
            <li key={s}>{tr(s)}</li>
          ))}
        </ul>
      </details>
      <details>
        <summary>{tr("Задачи в шаблоне")}</summary>
        <ul>
          {initial.snapshot.tasks.map((t) => (
            <li key={t.id}>
              {t.parentId ? "↳ " : ""}
              {t.title} {tr("· пунктов чек-листа:")} {t.checklist.length}
            </li>
          ))}
        </ul>
      </details>
      <fieldset disabled={frozen} hidden={!current.canManage}>
        <legend>{tr("Управление шаблоном")}</legend>
        <label>
          {tr("Имя")}
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </label>
        <div className="work-template-actions">
          <Button variant="outline" onClick={() => change({ name })}>
            {tr("Переименовать")}
          </Button>
          <Button variant="outline" onClick={() => change({ refresh: true })}>
            {tr("Обновить состав шаблона")}
          </Button>
          <Button variant="outline" onClick={() => change({ archived: !current.archived })}>
            {current.archived ? tr("Восстановить") : tr("Архивировать")}
          </Button>
        </div>
        {base !== current.version && (
          <p role="status">
            {tr("Метаданные обновились. Черновик сохранён.")}{" "}
            <Button variant="outline" onClick={() => setBase(current.version)}>
              {tr("Использовать текущую версию")}
            </Button>
          </p>
        )}
      </fieldset>
      <fieldset disabled={frozen || current.archived || !current.canUse}>
        <legend>{tr("Создать по шаблону")}</legend>
        {initial.kind === "project" ? (
          <label>
            {tr("Имя нового проекта")}
            <Input value={projectName} onChange={(e) => setProjectName(e.target.value)} maxLength={100} />
          </label>
        ) : (
          <label>
            {tr("Целевая доска в проекте «{0}»", project.name)}
            <select value={boardId} onChange={(e) => setBoardId(e.target.value)}>
              <option value="">{tr("Выберите доску")}</option>
              {boards.data
                ?.filter((b) => !b.archived)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
            {boards.isPending && <p role="status">{tr("Загружаем доски…")}</p>}
            {boards.isError && (
              <p role="alert">
                {tr("Доски недоступны")}{" "}
                <Button onClick={() => void boards.refetch()}>{tr("Повторить")}</Button>
              </p>
            )}
          </label>
        )}
        <label>
          {tr("Сдвиг всех дат, дней")}
          <Input
            type="number"
            min={-3660}
            max={3660}
            value={offset}
            onChange={(e) => setOffset(e.target.value)}
          />
        </label>
        <p>
          {tr(
            "Все задачи попадут в первую колонку «к выполнению» соответствующей доски, чек-листы будут незавершёнными. Исполнителей назначите после создания.",
          )}
        </p>
        <Button
          disabled={initial.kind === "task" && !project.capabilities.includes("manage_structure")}
          onClick={() => {
            const p = WorkTemplateApplySchema.safeParse({
              commandId: crypto.randomUUID(),
              payload: {
                revisionId: initial.revisionId,
                dateOffsetDays: offset.trim() ? Number(offset) : NaN,
                ...(initial.kind === "project" ? { name: projectName } : { projectId: project.id, boardId }),
              },
            });
            if (!p.success) {
              setInvalid(tr("Укажите имя проекта или доску и целое число дней сдвига"));
              return;
            }
            setInvalid("");
            apply.submit(p.data);
          }}
        >
          {apply.isPending ? tr("Создаём структуру…") : tr("Создать из шаблона")}
        </Button>
      </fieldset>
      {(invalid || update.isError || apply.isError) && (
        <p role="alert">
          {invalid ||
            explain(update.error ?? apply.error, tr("Операция не выполнена; введённые значения сохранены"))}
        </p>
      )}
      {update.isError && update.frozen && (
        <Button onClick={() => update.submit({} as WorkTemplateUpdate)}>{tr("Повторить изменение")}</Button>
      )}
      {apply.isError && apply.frozen && (
        <Button onClick={() => apply.submit({} as WorkTemplateApply)}>{tr("Повторить создание")}</Button>
      )}
    </div>
  );
}
