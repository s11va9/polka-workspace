import { tr } from "@polka/ui/locale";
import { useState, type RefObject } from "react";
import { ArrowUp, ArrowDown, Archive, RotateCcw, Plus } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { tasksLabel, type ConceptBoard } from "./board-model.js";
import type { ConceptTask } from "./demo-data.js";

export function BoardManager({
  boards,
  tasks,
  project,
  activeId,
  container,
  onCreate,
  onRename,
  onArchive,
  onRestore,
  onMove,
  onChoose,
  onOpenChange,
  open,
  returnFocus,
}: {
  open: boolean;
  returnFocus: RefObject<HTMLButtonElement | null>;
  boards: ConceptBoard[];
  tasks: ConceptTask[];
  project: string;
  activeId: string;
  container: RefObject<HTMLDivElement | null>;
  onCreate: (name: string) => string;
  onRename: (id: string, name: string) => string;
  onArchive: (id: string) => string;
  onRestore: (id: string) => void;
  onMove: (id: string, direction: number) => void;
  onChoose: (id: string) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [rename, setRename] = useState("");
  const [error, setError] = useState("");
  const [confirmArchive, setConfirmArchive] = useState<ConceptBoard | null>(null);
  const changeOpen = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setRenaming(null);
      setConfirmArchive(null);
      setError("");
      setName("");
    }
  };
  const active = boards.filter((b) => !b.archived);
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        closeLabel={tr("Закрыть управление досками")}
        container={container}
        finalFocus={returnFocus}
        className="pc-board-manager"
      >
        <DialogHeader>
          <DialogTitle>{tr("Доски проекта «{0}»", project)}</DialogTitle>
          <DialogDescription>
            {tr("У каждой доски свои колонки и задачи. Архивирование сохраняет данные.")}
          </DialogDescription>
        </DialogHeader>
        <div className="pc-board-manager-list" aria-label={tr("Доски проекта")}>
          {boards.map((board) => (
            <div key={board.id} className="pc-managed-board" data-board-id={board.id}>
              {renaming === board.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const result = onRename(board.id, rename);
                    setError(result);
                    if (!result) setRenaming(null);
                  }}
                >
                  <Input
                    aria-label={tr("Новое название доски")}
                    autoFocus
                    value={rename}
                    maxLength={48}
                    onChange={(e) => setRename(e.target.value)}
                  />
                  <Button type="submit" size="sm">
                    {tr("Сохранить название")}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setRenaming(null)}>
                    {tr("Отмена")}
                  </Button>
                </form>
              ) : (
                <>
                  <div className="pc-board-row-title">
                    <b>{board.name}</b>
                    <small>
                      {tasksLabel(tasks.filter((t) => t.board === board.id).length)} ·{" "}
                      {board.archived
                        ? tr("В архиве")
                        : board.id === activeId
                          ? tr("Текущая")
                          : tr("Активная")}
                    </small>
                  </div>
                  <div className="pc-board-row-actions">
                    {!board.archived && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onChoose(board.id);
                          changeOpen(false);
                        }}
                      >
                        {tr("Открыть")}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={tr("Переименовать доску: {0}", board.name)}
                      onClick={() => {
                        setRenaming(board.id);
                        setRename(board.name);
                        setError("");
                      }}
                    >
                      {tr("Переименовать")}
                    </Button>
                    {!board.archived && (
                      <>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tr("Выше: {0}", board.name)}
                          disabled={active[0]?.id === board.id}
                          onClick={() => onMove(board.id, -1)}
                        >
                          <ArrowUp size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tr("Ниже: {0}", board.name)}
                          disabled={active.at(-1)?.id === board.id}
                          onClick={() => onMove(board.id, 1)}
                        >
                          <ArrowDown size={14} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={tr("Архивировать доску: {0}", board.name)}
                          title={
                            active.length === 1
                              ? tr("В проекте нужна хотя бы одна активная доска")
                              : tr("Архивировать")
                          }
                          disabled={active.length === 1}
                          onClick={() => {
                            setConfirmArchive(board);
                            setError("");
                          }}
                        >
                          <Archive size={14} />
                        </Button>
                      </>
                    )}
                    {board.archived && (
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={tr("Восстановить доску: {0}", board.name)}
                        onClick={() => onRestore(board.id)}
                      >
                        <RotateCcw size={14} />
                        {tr("Восстановить")}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
        {confirmArchive && (
          <div className="pc-board-confirm" role="group" aria-label={tr("Подтверждение архивирования")}>
            <b>{tr("Архивировать «{0}»?", confirmArchive.name)}</b>
            <p>{tr("Задачи сохранятся. Доска исчезнет из активного списка.")}</p>
            <Button
              variant="destructive"
              onClick={() => {
                const result = onArchive(confirmArchive.id);
                setError(result);
                if (!result) setConfirmArchive(null);
              }}
            >
              {tr("Подтвердить архивирование")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmArchive(null)}>
              {tr("Отмена")}
            </Button>
          </div>
        )}
        <form
          className="pc-new-board-form"
          onSubmit={(e) => {
            e.preventDefault();
            const result = onCreate(name);
            setError(result);
            if (!result) {
              setName("");
              changeOpen(false);
            }
          }}
        >
          <label htmlFor="new-board-name">{tr("Новая доска")}</label>
          <div>
            <Input
              id="new-board-name"
              aria-label={tr("Название новой доски")}
              required
              value={name}
              maxLength={48}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("Например, Поддержка")}
            />
            <Button type="submit" disabled={!name.trim()}>
              <Plus size={14} />
              {tr("Создать доску")}
            </Button>
          </div>
        </form>
        {error && <p role="alert">{error}</p>}
        <small className="pc-board-demo-hint">{tr("Макет · изменения до перезагрузки")}</small>
      </DialogContent>
    </Dialog>
  );
}
