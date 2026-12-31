import { currentLanguage, tr } from "@polka/ui/locale";
import { useCallback, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Board, BoardColumn, Project } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { Plus, Archive, RotateCcw, ArrowUp, ArrowDown, ChevronDown } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
type BoardCommand = Parameters<typeof client.configureBoard>[1];
export const tones = ["purple", "blue", "orange", "sage", "rose", "sand"] as const;
export const toneNames = {
  get purple() {
    return tr("Фиолетовый");
  },
  get blue() {
    return tr("Синий");
  },
  get orange() {
    return tr("Оранжевый");
  },
  get sage() {
    return tr("Зелёный");
  },
  get rose() {
    return tr("Розовый");
  },
  get sand() {
    return tr("Песочный");
  },
};
function TonePicker({
  label,
  value,
  onChange,
  container,
}: {
  label: string;
  value: BoardColumn["tone"];
  onChange: (tone: BoardColumn["tone"]) => void;
  container: RefObject<HTMLDivElement | null>;
}) {
  return (
    <DropdownMenu orientation="horizontal">
      <DropdownMenuTrigger
        render={<Button type="button" variant="outline" />}
        aria-label={label}
        title={label + " · " + toneNames[value]}
        className="column-tone-picker"
      >
        <span className={`column-swatch ${value}`} aria-hidden="true" />
        <ChevronDown size={12} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent container={container} className="column-tone-popup" aria-label={label}>
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as BoardColumn["tone"])}>
          {tones.map((tone) => (
            <DropdownMenuRadioItem
              key={tone}
              value={tone}
              closeOnClick
              aria-label={toneNames[tone]}
              title={toneNames[tone]}
            >
              <span className={`column-swatch ${tone}`} aria-hidden="true" />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export function useBoardRefresh() {
  const cache = useQueryClient();
  return () => {
    for (const key of [
      "boards",
      "board",
      "board-columns",
      "board-column",
      "task-query",
      "saved-views",
      "my-work",
      "personal",
      "tasks",
      "task-card",
      "task-structure",
      "task-history",
      "task-links",
      "task-recovery",
      "projects",
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  };
}
export function BoardManagement({
  project,
  boards,
  selected,
  onSelect,
  open,
  focusColumn,
  onOpenChange,
}: {
  project: Project;
  boards: Board[];
  selected: string;
  onSelect: (id: string) => void;
  open: boolean;
  focusColumn?: string | null;
  onOpenChange: (open: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  // The target may mount after the board columns have loaded.
  const focusName = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input || !open) return;
      const frame = requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
      return () => cancelAnimationFrame(frame);
    },
    [open],
  );
  const refresh = useBoardRefresh();
  const [name, setName] = useState(""),
    [columnName, setColumnName] = useState(""),
    [state, setState] = useState<"todo" | "doing" | "done">("todo"),
    [tone, setTone] = useState<BoardColumn["tone"]>("purple");
  const [editing, setEditing] = useState<Record<string, string>>({}),
    [colors, setColors] = useState<Record<string, BoardColumn["tone"]>>({}),
    [error, setError] = useState(""),
    [held, setHeld] = useState<BoardCommand>();
  const b = boards.find((x) => x.id === selected) ?? boards[0];
  const q = useQuery({
    queryKey: ["board-columns", b?.id],
    queryFn: () => client.boardColumns(b!.id),
    enabled: open && !!b,
  });
  const m = useMutation({
    mutationFn: (cmd: BoardCommand) => client.configureBoard(project.id, cmd),
    onSuccess: (out, cmd) => {
      setHeld(undefined);
      setError("");
      refresh();
      if (cmd.payload.action === "createBoard") {
        setName("");
        onSelect(out.boardId);
      }
      if (cmd.payload.action === "createColumn") setColumnName("");
      setEditing({});
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось сохранить. Повторите ту же команду.")));
      if (e instanceof ApiError && e.status < 500) {
        setHeld(undefined);
        refresh();
      }
    },
  });
  const send = (payload: BoardCommand["payload"]) => {
    const cmd: BoardCommand = {
      commandId: crypto.randomUUID(),
      ...("boardId" in payload
        ? { expectedVersion: boards.find((x) => x.id === payload.boardId)!.version }
        : {}),
      payload,
    };
    setHeld(cmd);
    m.mutate(cmd);
  };
  const busy = m.isPending || !!held,
    can = project.capabilities.includes("manage_structure");
  const reorder = (items: { id: string }[], id: string, delta: number, kind: "boards" | "columns") => {
    const ids = items.map((x) => x.id),
      i = ids.indexOf(id),
      j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    send(
      kind === "boards"
        ? { action: "reorderBoards", boardId: id, ids }
        : { action: "reorderColumns", boardId: b!.id, ids },
    );
  };
  return (
    <>
      <div ref={host} className="shell-dialog-host" />
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          ref={dialog}
          container={host}
          className="board-management"
          closeLabel={tr("Закрыть управление досками")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Управление досками")}</DialogTitle>
            <DialogDescription>
              {tr(
                "У каждой доски свои колонки. Перенос сохраняет задачи и их историю. Архив можно восстановить.",
              )}
            </DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy || !can}>
            <legend>{tr("Доски проекта")}</legend>
            <div className="board-settings-list">
              {boards.map((x, i) => (
                <div className={"board-settings-row " + (x.id === b?.id ? "selected" : "")} key={x.id}>
                  <button
                    className="board-pick"
                    onClick={() => onSelect(x.id)}
                    aria-label={tr("Настроить доску {0}", x.name)}
                  >
                    {x.taskCount} {tr("задач")}
                    {x.archived ? tr(" · Архив") : ""}
                  </button>
                  <Input
                    aria-label={tr("Название доски {0}", x.name)}
                    value={editing[x.id] ?? x.name}
                    onChange={(e) => setEditing({ ...editing, [x.id]: e.target.value })}
                    maxLength={80}
                  />
                  <Button
                    variant="outline"
                    disabled={!editing[x.id]?.trim()}
                    onClick={() => send({ action: "renameBoard", boardId: x.id, name: editing[x.id]! })}
                  >
                    {tr("Сохранить")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr("Доска {0} выше", x.name)}
                    disabled={i === 0}
                    onClick={() => reorder(boards, x.id, -1, "boards")}
                  >
                    <ArrowUp size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr("Доска {0} ниже", x.name)}
                    disabled={i === boards.length - 1}
                    onClick={() => reorder(boards, x.id, 1, "boards")}
                  >
                    <ArrowDown size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={tr(
                      "{0} доску {1}",
                      x.archived ? tr("Восстановить") : tr("Архивировать"),
                      x.name,
                    )}
                    disabled={!x.archived && boards.filter((x) => !x.archived).length === 1}
                    onClick={() => {
                      if (
                        x.archived ||
                        confirm(
                          tr(
                            "Архивировать доску «{0}»? Задачи сохранятся, доску можно восстановить.",
                            x.name,
                          ),
                        )
                      )
                        send({ action: x.archived ? "restoreBoard" : "archiveBoard", boardId: x.id });
                    }}
                  >
                    {x.archived ? <RotateCcw size={15} /> : <Archive size={15} />}
                  </Button>
                </div>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) send({ action: "createBoard", name, initialLanguage: currentLanguage() });
              }}
              className="board-new-form"
            >
              <Input
                aria-label={tr("Название новой доски")}
                placeholder={tr("Например, Фронт")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
              />
              <Button type="submit" disabled={!name.trim() || boards.length >= 50}>
                <Plus size={15} />
                {tr("Создать доску")}
              </Button>
            </form>
          </fieldset>
          {b && (
            <fieldset disabled={busy || !can || b.archived}>
              <legend>
                {tr("Колонки ·")} {b.name}
              </legend>
              {b.archived && <p>{tr("Для изменений восстановите доску.")}</p>}
              {q.isPending && <p>{tr("Загружаем колонки…")}</p>}
              {q.isError && (
                <p role="alert">
                  {tr("Колонки недоступны.")}{" "}
                  <Button onClick={() => void q.refetch()}>{tr("Повторить")}</Button>
                </p>
              )}
              {q.data && !q.isError && (
                <div className="board-settings-list">
                  {q.data.map((k, i) => (
                    <div className="board-settings-row" key={k.id}>
                      <TonePicker
                        container={dialog}
                        label={tr("Цвет колонки {0}", k.name)}
                        value={colors[k.id] ?? k.tone}
                        onChange={(tone) => setColors({ ...colors, [k.id]: tone })}
                      />
                      <Input
                        ref={focusColumn === k.id ? focusName : undefined}
                        aria-label={tr("Название колонки {0}", k.name)}
                        title={tr(
                          "Статус задач в колонке — {0}",
                          { todo: tr("в плане"), doing: tr("в работе"), done: tr("выполнены") }[k.state],
                        )}
                        value={editing[k.id] ?? k.name}
                        onChange={(e) => setEditing({ ...editing, [k.id]: e.target.value })}
                        maxLength={80}
                      />
                      {k.archived && <span className="board-note">{tr("В архиве")}</span>}
                      <Button
                        variant="outline"
                        onClick={() =>
                          send({
                            action: "renameColumn",
                            boardId: b.id,
                            columnId: k.id,
                            name: editing[k.id] ?? k.name,
                            tone: colors[k.id] ?? k.tone,
                          })
                        }
                      >
                        {tr("Сохранить")}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tr("Колонка {0} выше", k.name)}
                        disabled={i === 0}
                        onClick={() => reorder(q.data, k.id, -1, "columns")}
                      >
                        <ArrowUp size={15} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tr("Колонка {0} ниже", k.name)}
                        disabled={i === q.data!.length - 1}
                        onClick={() => reorder(q.data!, k.id, 1, "columns")}
                      >
                        <ArrowDown size={15} />
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={tr(
                          "{0} колонку {1}",
                          k.archived ? tr("Восстановить") : tr("Архивировать"),
                          k.name,
                        )}
                        onClick={() =>
                          send({
                            action: k.archived ? "restoreColumn" : "archiveColumn",
                            boardId: b.id,
                            columnId: k.id,
                          })
                        }
                      >
                        {k.archived ? <RotateCcw size={15} /> : <Archive size={15} />}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="board-new-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (columnName.trim())
                    send({ action: "createColumn", boardId: b.id, name: columnName, state, tone });
                }}
              >
                <TonePicker
                  container={dialog}
                  label={tr("Цвет новой колонки")}
                  value={tone}
                  onChange={setTone}
                />
                <Input
                  ref={focusColumn === "new" ? focusName : undefined}
                  aria-label={tr("Название новой колонки")}
                  value={columnName}
                  onChange={(e) => setColumnName(e.target.value)}
                  placeholder={tr("Например, Ожидает ответа")}
                  maxLength={80}
                />
                <label className="board-column-accounting">
                  {tr("Как учитывать задачи")}
                  <select
                    aria-label={tr("Как учитывать задачи в новой колонке")}
                    value={state}
                    onChange={(e) => setState(e.target.value as typeof state)}
                  >
                    <option value="todo">{tr("В плане")}</option>
                    <option value="doing">{tr("В работе")}</option>
                    <option value="done">{tr("Выполнены")}</option>
                  </select>
                </label>
                <Button type="submit" disabled={!columnName.trim()}>
                  {tr("Создать колонку")}
                </Button>
              </form>
              <p className="board-note">
                {tr(
                  "При переносе в колонку задача получает выбранный статус. Его используют фильтры и отчёты.",
                )}
              </p>
            </fieldset>
          )}
          {!can && <p>{tr("Управление доступно участникам с правом менять структуру.")}</p>}
          {held && !m.isPending && (
            <Button onClick={() => m.mutate(held)}>{tr("Повторить сохранение")}</Button>
          )}
          {error && <p role="alert">{error}</p>}
        </DialogContent>
      </Dialog>
    </>
  );
}
