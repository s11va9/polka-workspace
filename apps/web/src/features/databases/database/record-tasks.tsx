import { tr } from "@polka/ui/locale";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2, Plus } from "lucide-react";
import { ShadcnButton as Button, ShadcnInput as Input } from "@polka/ui/shadcn";
import type { Database, DatabaseRecord } from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import { useChoiceSearch, useTaskChoices } from "../../tasks/task-choices.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import { AssigneePicker } from "../../tasks/task-pickers.js";

type Intent =
  | { kind: "create"; input: Parameters<typeof client.createTask>[0] }
  | { kind: "link"; taskId: string; input: Parameters<typeof client.editTaskLinks>[1] };
const states = {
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

export function RecordTasks({
  db,
  record,
  projectId,
  people,
}: {
  db: Database;
  record: DatabaseRecord;
  projectId: string;
  people: { id: string; name: string }[];
}) {
  const cache = useQueryClient();
  const links = useQuery({
    queryKey: ["page-links", record.pageId, "task-status"],
    queryFn: () => client.pageLinks(record.pageId, true),
    refetchInterval: 15000,
  });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => client.projects() });
  const project = projects.data?.find((p) => p.id === projectId);
  const writable = !!(
    db.canEdit &&
    !db.archived &&
    !record.archived &&
    project &&
    !project.archived &&
    project.capabilities.includes("edit_fields")
  );
  const canCreate = writable && project?.capabilities.includes("create");
  const [mode, setMode] = useState<"link" | "create" | null>(null);
  const [chosen, setChosen] = useState("");
  const [title, setTitle] = useState(record.title);
  const fieldValue = (type: "date" | "person") => {
    const values = db.properties
      .filter((p) => !p.archived && p.type === type)
      .map((p) => record.values[p.id])
      .filter((v): v is string => typeof v === "string");
    return values.length === 1 ? values[0]! : null;
  };
  const [due, setDue] = useState<string | null>(null);
  const [valid, setValid] = useState(true);
  const [assignees, setAssignees] = useState<string[]>([]);
  const startCreation = () => {
    const id = fieldValue("person");
    setAssignees(id && people.some((p) => p.id === id) ? [id] : []);
    setDue(fieldValue("date"));
    setTitle(record.title);
    setValid(true);
    setMode("create");
  };
  const search = useChoiceSearch();
  const choices = useTaskChoices(projectId, search.term, writable && mode === "link");
  const related = links.data?.backlinks.filter((r) => r.type === "task") ?? [];
  const available =
    choices.data?.pages.flatMap((p) => p.tasks).filter((t) => !related.some((r) => r.id === t.id)) ?? [];
  const selected = available.find((task) => task.id === chosen);
  const refresh = () => {
    for (const key of ["page-links", "task-links", "task-card", "task-query", "board", "my-work", "tasks"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const op = useCommand<Intent>(
    async (intent) => {
      if (intent.kind === "create") return client.createTask(intent.input);
      return client.editTaskLinks(intent.taskId, intent.input);
    },
    () => {
      setMode(null);
      setChosen("");
      search.setInput("");
      refresh();
    },
    refresh,
  );
  const showActions = writable && links.isSuccess;
  if (links.isSuccess && !related.length && !writable) return null;
  return (
    <section className="record-tasks" aria-label={tr("Задачи записи")}>
      <h3>{tr("Связанные задачи")}</h3>
      {links.isPending && <p role="status">{tr("Загружаем связи…")}</p>}
      {links.isError && (
        <p role="alert">
          {tr("Связи недоступны.")}{" "}
          <Button variant="link" onClick={() => void links.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {links.isSuccess && related.length > 0 && (
        <ul>
          {related.map((task) => (
            <li key={task.id}>
              <a href={`/?task=${encodeURIComponent(task.key ?? task.id)}`}>
                {task.key} · {task.title}
              </a>
              {task.status && <span>{states[task.status]}</span>}
            </li>
          ))}
        </ul>
      )}
      {showActions && !mode && (
        <div className="record-task-actions">
          <Button variant="outline" size="sm" onClick={() => setMode("link")}>
            <Link2 size={14} />
            {tr("Связать с задачей")}
          </Button>
          {canCreate && (
            <Button variant="outline" size="sm" onClick={startCreation}>
              <Plus size={14} />
              {tr("Создать задачу")}
            </Button>
          )}
        </div>
      )}
      {showActions && mode && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "create" && canCreate && title.trim() && valid)
              op.submit({
                kind: "create",
                input: {
                  commandId: crypto.randomUUID(),
                  payload: {
                    projectId,
                    sourcePageId: record.pageId,
                    title: title.trim(),
                    ...(due ? { dueDate: due } : {}),
                    assigneeIds: assignees,
                  },
                },
              });
            if (mode === "link" && selected)
              op.submit({
                kind: "link",
                taskId: selected.id,
                input: {
                  commandId: crypto.randomUUID(),
                  expectedVersion: selected.version,
                  payload: { action: "add", kind: "page", targetId: record.pageId },
                },
              });
          }}
        >
          {mode === "link" ? (
            <>
              <label>
                {tr("Найти задачу")}
                <Input
                  autoFocus
                  placeholder={tr("Номер или название")}
                  value={search.input}
                  disabled={op.frozen}
                  onChange={(e) => {
                    search.setInput(e.target.value);
                    setChosen("");
                  }}
                />
              </label>
              {choices.isError ? (
                <p role="alert">
                  {tr("Не удалось загрузить задачи.")}{" "}
                  <Button variant="link" type="button" onClick={() => void choices.refetch()}>
                    {tr("Повторить")}
                  </Button>
                </p>
              ) : (
                <div className="record-task-results" role="radiogroup" aria-label={tr("Задачи проекта")}>
                  {available.map((t) => (
                    <label key={t.id}>
                      <input
                        type="radio"
                        name="record-task"
                        checked={chosen === t.id}
                        disabled={op.frozen || search.settling}
                        onChange={() => setChosen(t.id)}
                      />
                      {t.key} · {t.title}
                    </label>
                  ))}
                  {search.settling || choices.isPending ? (
                    <p role="status">{tr("Ищем…")}</p>
                  ) : (
                    available.length === 0 && <p>{tr("Подходящих задач нет")}</p>
                  )}
                  {choices.hasNextPage && (
                    <Button
                      variant="link"
                      type="button"
                      disabled={choices.isFetchingNextPage}
                      onClick={() => void choices.fetchNextPage()}
                    >
                      {tr("Ещё задачи")}
                    </Button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <label>
                {tr("Название задачи")}
                <Input
                  autoFocus
                  required
                  maxLength={200}
                  value={title}
                  disabled={op.frozen}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <TaskDateField
                label={tr("Срок проверки")}
                value={due}
                onChange={setDue}
                disabled={op.frozen}
                onValidityChange={setValid}
              />
              <AssigneePicker
                people={people}
                value={assignees}
                onChange={setAssignees}
                disabled={op.frozen}
              />
            </>
          )}
          {op.isError && (
            <p role="alert">{explain(op.error, tr("Не удалось сохранить связь. Повторите попытку."))}</p>
          )}
          <div className="record-task-actions">
            <Button
              type="submit"
              disabled={
                op.isPending || (mode === "link" ? !selected || search.settling : !title.trim() || !valid)
              }
            >
              {op.isPending ? tr("Сохраняем…") : mode === "create" ? tr("Создать и связать") : tr("Связать")}
            </Button>
            <Button
              variant="ghost"
              type="button"
              disabled={op.frozen}
              onClick={() => {
                setMode(null);
                op.reset();
              }}
            >
              {tr("Отмена")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
