import { tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { Board, MovePlacement, Project, Task } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import { useBoardRefresh } from "./management.js";
export function MoveTaskDialog({
  task,
  project,
  boards: initialBoards,
  onClose,
}: {
  task: Task;
  project: Project;
  boards?: Board[];
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    refresh = useBoardRefresh();
  const boards = useQuery({
    queryKey: ["boards", project.id],
    queryFn: () => client.boards(project.id),
    initialData: initialBoards,
  });
  const [destination, setDestination] = useState(task.boardId ?? initialBoards?.[0]?.id ?? ""),
    [column, setColumn] = useState(""),
    [error, setError] = useState(""),
    [held, setHeld] = useState<MovePlacement>();
  const card = useQuery({ queryKey: ["task-card", task.id], queryFn: () => client.task(task.id) });
  const source = useQuery({
    queryKey: ["board", card.data?.boardId],
    queryFn: () => client.board(card.data!.boardId!),
    enabled: !!card.data?.boardId,
  });
  const target = useQuery({
    queryKey: ["board", destination],
    queryFn: () => client.board(destination),
    enabled: !!destination,
  });
  const selected =
    target.data?.columns.find((x) => x.id === column) ??
    target.data?.columns.find((x) => x.id === (card.data?.columnId ?? task.columnId)) ??
    target.data?.columns.find((x) => x.state === (card.data?.status ?? task.status)) ??
    target.data?.columns[0];
  const m = useMutation({
    networkMode: "always",
    mutationFn: (cmd: MovePlacement) => client.movePlacement(task.id, cmd),
    onSuccess: () => {
      setHeld(undefined);
      refresh();
      onClose();
    },
    onError: (e) => {
      setError(explain(e, tr("Перенос не подтверждён. Повторите ту же команду.")));
      if (e instanceof ApiError && e.status < 500) {
        setHeld(undefined);
        refresh();
      }
    },
  });
  const loaded =
      card.data &&
      source.data &&
      target.data &&
      selected &&
      boards.data &&
      !boards.isError &&
      !card.isError &&
      !source.isError &&
      !target.isError &&
      !card.isFetching &&
      !source.isFetching &&
      !target.isFetching,
    can =
      !project.archived &&
      !card.data?.boardArchived &&
      !card.data?.archived &&
      !card.data?.deleted &&
      !source.data?.board.archived &&
      !target.data?.board.archived &&
      project.capabilities.includes("edit_fields") &&
      (!selected || selected.state === card.data?.status || project.capabilities.includes("change_status"));
  return (
    <>
      <div ref={host} className="shell-dialog-host" />
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !m.isPending) onClose();
        }}
      >
        <DialogContent container={host} className="board-move-dialog" closeLabel={tr("Закрыть перенос")}>
          <DialogHeader>
            <DialogTitle>{tr("Перенести задачу")}</DialogTitle>
            <DialogDescription>
              {task.title}
              {tr(
                ". Задача переместится в конец выбранной колонки. Номер и история сохранятся, подзадачи останутся на своих досках.",
              )}
            </DialogDescription>
          </DialogHeader>
          <label>
            {tr("Доска")}
            <select
              aria-label={tr("Доска назначения")}
              value={destination}
              disabled={m.isPending || !!held}
              onChange={(e) => {
                setDestination(e.target.value);
                setColumn("");
              }}
            >
              {boards.data
                ?.filter((b) => !b.archived)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {tr("Колонка")}
            <select
              aria-label={tr("Колонка назначения")}
              value={selected?.id ?? ""}
              disabled={!target.isSuccess || m.isPending || !!held}
              onChange={(e) => setColumn(e.target.value)}
            >
              {target.data?.columns.map((k) => (
                <option
                  key={k.id}
                  value={k.id}
                  disabled={k.state !== card.data?.status && !project.capabilities.includes("change_status")}
                >
                  {k.name}
                </option>
              ))}
            </select>
          </label>
          {(boards.isError || source.isError || target.isError || card.isError) && (
            <p role="alert">
              {tr("Данные недоступны.")}{" "}
              <Button
                onClick={() => {
                  void boards.refetch();
                  void source.refetch();
                  void target.refetch();
                  void card.refetch();
                }}
              >
                {tr("Повторить загрузку")}
              </Button>
            </p>
          )}
          {!loaded && !error && <p aria-live="polite">{tr("Загружаем размещение…")}</p>}
          <Button
            disabled={m.isPending || !can || (!held && !loaded)}
            onClick={() => {
              if (!held && !loaded) return;
              const cmd = held ?? {
                commandId: crypto.randomUUID(),
                expectedVersion: card.data!.version,
                sourceBoardVersion: source.data!.board.version,
                destinationBoardVersion: target.data!.board.version,
                payload: { sourceColumnId: card.data!.columnId!, columnId: selected!.id, beforeId: null },
              };
              setHeld(cmd);
              m.mutate(cmd);
            }}
          >
            {held ? tr("Повторить перенос") : tr("Перенести")}
          </Button>
          {error && <p role="alert">{error}</p>}
          {held && m.isError && (
            <Button variant="ghost" onClick={onClose}>
              {tr("Закрыть и проверить доску")}
            </Button>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
