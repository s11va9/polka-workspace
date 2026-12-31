import { formatDay, tr } from "@polka/ui/locale";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { UpdateTaskSchema, type Task } from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import { shift } from "./day.js";
import "./date-edit.css";

export function DateEdit({
  task,
  offset = 0,
  container,
  onClose,
  refresh,
}: {
  task: Task;
  offset?: number;
  container: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  refresh: () => void;
}) {
  const [start, setStart] = useState(task.startDate ? shift(task.startDate, offset) : ""),
    [end, setEnd] = useState(task.dueDate ? shift(task.dueDate, offset) : ""),
    [startValid, setStartValid] = useState(true),
    [endValid, setEndValid] = useState(true),
    [error, setError] = useState(""),
    [milestone, setMilestone] = useState(task.milestone ?? false),
    [expectedVersion, setExpectedVersion] = useState(task.version);
  const q = useQuery({ queryKey: ["task-card", task.id], queryFn: () => client.task(task.id) }),
    current = q.data ?? task;
  const op = useCommand(
    (input: Parameters<typeof client.updateTask>[1]) => client.updateTask(task.id, input),
    () => {
      refresh();
      onClose();
    },
    refresh,
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !op.frozen) onClose();
      }}
    >
      <DialogContent container={container.current} className="planning-dialog">
        <DialogHeader>
          <DialogTitle>{tr("Даты задачи")}</DialogTitle>
          <DialogDescription>
            {task.title}
            <span>{offset ? tr("Подтвердите перенос дат") : tr("Обе даты входят в период задачи")}</span>
          </DialogDescription>
        </DialogHeader>
        {q.isError ? (
          <p role="alert">
            {tr("Задача недоступна.")}{" "}
            <Button variant="ghost" onClick={() => void q.refetch()}>
              {tr("Повторить")}
            </Button>
          </p>
        ) : (
          <form
            className="calendar-dates-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!startValid || !endValid) return;
              if (start && (!end || start > end)) {
                setError(tr("Начало должно быть не позже срока"));
                return;
              }
              if (milestone && (!end || (start && start !== end))) {
                setError(tr("Веха должна иметь срок и занимать один день"));
                return;
              }
              setError("");
              const input = {
                commandId: crypto.randomUUID(),
                expectedVersion,
                payload: { startDate: start || null, dueDate: end || null, milestone },
              };
              if (!UpdateTaskSchema.safeParse(input).success) {
                setError(tr("Проверьте даты: диапазон 2000–2199"));
                return;
              }
              op.submit(input);
            }}
          >
            <TaskDateField
              label={tr("Начало периода")}
              calendarButtonLabel={tr("Календарь начала")}
              value={start || null}
              disabled={op.frozen}
              onValidityChange={setStartValid}
              onChange={(value) => setStart(value ?? "")}
            />
            <TaskDateField
              label={tr("Окончание периода")}
              value={end || null}
              disabled={op.frozen}
              onValidityChange={setEndValid}
              onChange={(value) => setEnd(value ?? "")}
            />
            <label className="calendar-milestone">
              <input
                type="checkbox"
                aria-label={tr("Веха (один день)")}
                checked={milestone}
                disabled={op.frozen}
                onChange={(e) => setMilestone(e.target.checked)}
              />{" "}
              {tr("Веха (один день)")}
            </label>
            {(offset !== 0 || current.version !== expectedVersion) && (
              <p className="calendar-muted">
                {tr("Сохранённые даты ·")}{" "}
                {current.startDate ? formatDay(current.startDate) : tr("без начала")} —{" "}
                {current.dueDate ? formatDay(current.dueDate) : tr("без срока")}
              </p>
            )}
            {current.version !== expectedVersion && (
              <p role="alert">
                {tr("Задача изменена. Черновик сохранён; проверьте текущие даты перед повтором.")}
                <Button
                  type="button"
                  variant="outline"
                  disabled={op.frozen}
                  onClick={() => setExpectedVersion(current.version)}
                >
                  {tr("Использовать текущую версию")}
                </Button>
              </p>
            )}
            {(error || op.error) && (
              <p role="alert">
                {error || explain(op.error, tr("Даты не сохранены"))}
                {op.frozen && !op.isPending ? tr(" Результат неизвестен. Повторите исходную команду.") : ""}
              </p>
            )}
            <Button type="submit" disabled={op.isPending || q.isPending || !startValid || !endValid}>
              {op.frozen ? tr("Повторить сохранение дат") : tr("Сохранить даты")}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
