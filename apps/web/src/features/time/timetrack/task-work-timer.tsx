import { tr } from "@polka/ui/locale";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Play, Square, Timer } from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";

export function refreshTimeRecords(cache: QueryClient) {
  for (const key of ["time-entries", "time-entry", "time-report"])
    void cache.invalidateQueries({ queryKey: [key] });
}

type Command =
  | { action: "start"; commandId: string }
  | { action: "stop" | "cancel"; commandId: string; id: string; version: number };

export function TaskWorkTimer({
  taskId,
  me,
  canEdit,
  onOpen,
}: {
  taskId: string;
  me: string;
  canEdit: boolean;
  onOpen: (ref: string) => void;
}) {
  const cache = useQueryClient();
  const activeKey = ["time-active", me];
  const active = useQuery({
    queryKey: activeKey,
    queryFn: () => client.activeTimer(),
    refetchInterval: 15000,
  });
  const timer = active.data?.timer;
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!active.data?.timer) return;
    const base = Date.parse(active.data.serverNow) - Date.parse(active.data.timer.startedAt);
    const origin = performance.now();
    const update = () => setSeconds(Math.max(0, Math.floor((base + performance.now() - origin) / 1000)));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [active.data]);
  const sync = () => {
    void cache.invalidateQueries({ queryKey: activeKey });
    refreshTimeRecords(cache);
  };
  const op = useCommand(
    async (cmd: Command) => {
      const result =
        cmd.action === "start"
          ? await client.startTimer(taskId, { commandId: cmd.commandId })
          : await client.commandTimer(cmd.id, {
              commandId: cmd.commandId,
              expectedVersion: cmd.version,
              payload: { action: cmd.action },
            });
      await cache.cancelQueries({ queryKey: activeKey, exact: true });
      cache.setQueryData(activeKey, {
        timer: result.timer,
        serverNow: result.timer?.startedAt ?? new Date().toISOString(),
      });
      return result;
    },
    sync,
    sync,
  );
  const run = (action: Command["action"]) => {
    const commandId = crypto.randomUUID();
    if (action === "start") op.submit({ action, commandId });
    else if (timer) op.submit({ action, commandId, id: timer.id, version: timer.version });
  };
  if (!timer && !canEdit && !op.error) return null;
  const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return (
    <section className="task-work-timer" aria-label={tr("Таймер учёта рабочего времени")}>
      {active.isError ? (
        <>
          <span>{tr("Учёт времени недоступен")}</span>
          <Button variant="outline" size="sm" onClick={() => void active.refetch()}>
            {tr("Повторить загрузку")}
          </Button>
        </>
      ) : timer ? (
        <>
          <span className="task-work-running">
            <Timer size={15} aria-hidden />{" "}
            <span role="timer" aria-label={tr("Длительность учёта")}>
              {clock}
            </span>
          </span>
          {timer.task?.id === taskId ? (
            canEdit && (
              <Button variant="outline" size="sm" disabled={op.frozen} onClick={() => run("stop")}>
                <Square size={13} aria-hidden />
                {tr("Остановить и записать")}
              </Button>
            )
          ) : timer.task ? (
            <Button
              variant="ghost"
              size="sm"
              className="task-work-other"
              title={timer.task.title}
              onClick={() => onOpen(timer.task!.key ?? timer.task!.id)}
            >
              {tr("Учёт по задаче")} {timer.task.key ?? timer.task.title}
            </Button>
          ) : (
            <span>{tr("Источник учёта недоступен")}</span>
          )}
          <details className="task-work-more">
            <summary aria-label={tr("Другие действия учёта времени")}>{tr("Ещё")}</summary>
            <Button
              size="sm"
              variant="ghost"
              disabled={op.frozen}
              onClick={() => {
                if (window.confirm(tr("Завершить учёт без записи времени?"))) run("cancel");
              }}
            >
              {tr("Отменить без записи")}
            </Button>
          </details>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={!canEdit || active.isPending || op.frozen}
          onClick={() => run("start")}
        >
          <Play size={14} aria-hidden />
          {tr("Начать учёт")}
        </Button>
      )}
      {op.error && (
        <div role="alert">
          {explain(op.error, tr("Не удалось изменить состояние учёта"))}{" "}
          {op.frozen && !op.isPending && (
            <Button variant="ghost" size="sm" onClick={() => run("start")}>
              {tr("Повторить исходную команду")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
