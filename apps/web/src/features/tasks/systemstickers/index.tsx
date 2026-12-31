import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Timer, Hourglass, Pause, Play, MoreHorizontal, RotateCcw, X } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@polka/ui/shadcn";
import type { TaskClock, TaskClockCommand, TaskCard, Task } from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import "./clocks.css";
let tick = 0;
let interval: ReturnType<typeof setInterval> | undefined;
const subscribers = new Set<() => void>();
function subscribe(run: () => void) {
  subscribers.add(run);
  interval ??= setInterval(() => {
    tick++;
    for (const listener of subscribers) listener();
  }, 1000);
  return () => {
    subscribers.delete(run);
    if (!subscribers.size) {
      clearInterval(interval);
      interval = undefined;
    }
  };
}
const snapshot = () => tick;
function useClockValue(clock: TaskClock | undefined) {
  const sample = useRef({ key: "", at: performance.now() });
  const key = clock ? clock.serverNow + ":" + clock.version : "";
  if (sample.current.key !== key) sample.current = { key, at: performance.now() };
  useSyncExternalStore(clock?.state === "running" ? subscribe : () => () => {}, snapshot, snapshot);
  const advance = clock?.state === "running" ? Math.max(0, performance.now() - sample.current.at) : 0;
  return clock?.kind === "countdown"
    ? Math.max(0, (clock.remainingMs ?? 0) - advance)
    : (clock?.elapsedMs ?? 0) + advance;
}
function format(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const hours = Math.floor(seconds / 3600);
  return `${String(hours).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function ClockChip({ clock }: { clock: TaskClock }) {
  const value = useClockValue(clock);
  return (
    <span
      className={"task-clock-chip" + (clock.kind === "countdown" && value === 0 ? " expired" : "")}
      title={
        (clock.kind === "stopwatch" ? tr("Секундомер") : tr("Обратный таймер")) +
        ": " +
        format(value) +
        (clock.state === "paused" ? tr(" · Пауза") : "")
      }
    >
      {clock.kind === "countdown" ? (
        <Hourglass size={12} aria-hidden="true" />
      ) : (
        <Timer size={12} aria-hidden="true" />
      )}
      <span>{format(value)}</span>
      {clock.state === "paused" && <Pause size={10} aria-hidden="true" />}
    </span>
  );
}
export function ClockChips({ task }: { task: Task }) {
  const clocks = task.clocks?.filter((c) => c.state !== "disabled") ?? [];
  return clocks.length ? (
    <div className="task-clock-chips" aria-label={tr("Время задачи")}>
      {clocks.map((c) => (
        <ClockChip key={c.kind} clock={c} />
      ))}
    </div>
  ) : null;
}
function ClockControl({
  kind,
  clock,
  canEdit,
  done,
  busy,
  run,
  container,
}: {
  container: RefObject<HTMLElement | null>;
  kind: TaskClock["kind"];
  clock: TaskClock | undefined;
  canEdit: boolean;
  done: boolean;
  busy: boolean;
  run: (kind: TaskClock["kind"], action: TaskClockCommand["payload"]["action"], seconds?: number) => void;
}) {
  const value = useClockValue(clock),
    [minutes, setMinutes] = useState("60");
  useEffect(() => {
    if (clock?.durationSeconds) setMinutes(String(clock.durationSeconds / 60));
  }, [clock?.durationSeconds]);
  const present = clock && clock.state !== "disabled";
  const running = clock?.state === "running" && (kind === "stopwatch" || value > 0);
  const expired = kind === "countdown" && present && value === 0;
  const seconds = Math.round(Number(minutes) * 60);
  const valid = Number.isInteger(seconds) && seconds >= 1 && seconds <= 31536000;
  return (
    <div
      className="task-clock-control"
      aria-label={kind === "stopwatch" ? tr("Секундомер задачи") : tr("Обратный таймер задачи")}
    >
      <div className="task-clock-label">
        {kind === "countdown" ? (
          <Hourglass size={15} aria-hidden="true" />
        ) : (
          <Timer size={15} aria-hidden="true" />
        )}
        <span>{kind === "stopwatch" ? tr("Секундомер") : tr("Обратный таймер")}</span>
        <output className={expired ? "expired" : ""}>
          {present ? format(value) : kind === "stopwatch" ? "00:00:00" : "—"}
        </output>
      </div>
      {kind === "countdown" && canEdit && (!present || !running) && (
        <label className="task-clock-duration">
          {tr("Минуты")}
          <Input
            type="number"
            step="any"
            min="0.0166666667"
            max="525600"
            aria-label={tr("Длительность обратного таймера в минутах")}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            disabled={busy}
          />
        </label>
      )}
      {canEdit && (
        <div className="task-clock-actions">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || (!running && (done || (kind === "countdown" && !valid) || expired))}
            onClick={() =>
              run(kind, running ? "pause" : "start", kind === "countdown" && !running ? seconds : undefined)
            }
          >
            {running ? <Pause size={13} /> : <Play size={13} />}{" "}
            {running ? tr("Пауза") : present ? tr("Продолжить") : tr("Запустить")}
          </Button>
          {present && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={busy}
                    aria-label={
                      tr("Действия: ") + (kind === "stopwatch" ? tr("секундомер") : tr("обратный таймер"))
                    }
                  />
                }
              >
                {" "}
                <MoreHorizontal size={16} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" container={container} className="shell-board-menu">
                <DropdownMenuItem
                  disabled={kind === "countdown" && !valid}
                  onClick={() => run(kind, "reset", kind === "countdown" ? seconds : undefined)}
                >
                  <RotateCcw size={14} />
                  {tr("Сбросить")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => run(kind, "remove")}>
                  <X size={14} />
                  {tr("Убрать с задачи")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
    </div>
  );
}
export function TaskClockPanel({ card, canEdit }: { card: TaskCard; canEdit: boolean }) {
  const cache = useQueryClient(),
    host = useRef<HTMLElement | null>(null);
  const q = useQuery({
    queryKey: ["task-clocks", card.id],
    queryFn: () => client.taskClocks(card.id),
    refetchInterval: 5000,
  });
  const refresh = () => {
    for (const key of ["task-clocks", "task-card", "tasks", "board", "board-column", "task-query"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const last = useRef<TaskClockCommand | null>(null);
  const op = useCommand(
    (input: TaskClockCommand) => client.commandTaskClock(card.id, input),
    refresh,
    refresh,
  );
  const run = (kind: TaskClock["kind"], action: TaskClockCommand["payload"]["action"], seconds?: number) => {
    const input: TaskClockCommand = {
      commandId: crypto.randomUUID(),
      expectedVersion: q.data?.clocks.find((c) => c.kind === kind)?.version ?? 0,
      payload: { kind, action, ...(seconds !== undefined ? { durationSeconds: seconds } : {}) },
    };
    last.current = input;
    op.submit(input);
  };
  return (
    <section ref={host} className="task-clocks-panel" aria-label={tr("Таймеры задачи")}>
      {q.isPending ? (
        <p role="status">{tr("Загружаем таймеры…")}</p>
      ) : q.isError ? (
        <p role="alert">
          {explain(q.error, tr("Не удалось загрузить таймеры"))}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      ) : (
        <>
          <p className="task-clock-help">
            {tr(
              "Общие часы задачи видны всем участникам. Чтобы записать работу в отчёт, нажмите «Начать учёт» вверху карточки.",
            )}
          </p>
          {(["stopwatch", "countdown"] as const).map((kind) => (
            <ClockControl
              key={kind}
              kind={kind}
              clock={q.data.clocks.find((c) => c.kind === kind)}
              canEdit={canEdit}
              done={card.status === "done"}
              busy={op.frozen}
              container={host}
              run={run}
            />
          ))}
        </>
      )}
      {op.isError && (
        <p role="alert">
          {explain(op.error, tr("Не удалось изменить таймер"))}
          {op.frozen && (
            <Button
              variant="outline"
              onClick={() => {
                if (last.current) op.submit(last.current);
              }}
            >
              {tr("Повторить команду")}
            </Button>
          )}
        </p>
      )}
    </section>
  );
}
