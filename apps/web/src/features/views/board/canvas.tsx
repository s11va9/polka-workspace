import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import type { BoardSnapshot, Project, QuerySpec } from "@polka/contracts";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import { useBoardRefresh } from "./management.js";

type Command = Parameters<typeof client.configureBoard>[1];
type Gesture = {
  id: number;
  source: HTMLElement | null;
  startX: number;
  startY: number;
  scrollLeft: number;
  x: number;
  active: boolean;
  version: number;
  order: string[];
  visible: string[];
  before: string | null;
  marker: HTMLElement | null;
};
const columnSelector = "[data-column-id]";

export function BoardCanvas({
  snapshot,
  project,
  activeFilter,
  resultsReady,
  children,
}: {
  snapshot: BoardSnapshot;
  project: Project;
  activeFilter: QuerySpec | null;
  resultsReady: boolean;
  children: ReactNode;
}) {
  const canvas = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const frame = useRef(0);
  const beforeFilter = useRef<number | null>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    if (!activeFilter) {
      if (beforeFilter.current !== null) node.scrollLeft = beforeFilter.current;
      beforeFilter.current = null;
      return;
    }
    beforeFilter.current ??= node.scrollLeft;
    if (!resultsReady || gesture.current) return;
    const match = node.querySelector(".shell-task-card")?.closest(columnSelector);
    if (!match) return;
    const bounds = node.getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right) node.scrollLeft += rect.left - bounds.left;
  }, [activeFilter, resultsReady]);
  const board = snapshot.board;
  const canArrange =
    project.capabilities.includes("manage_structure") && !project.archived && !board.archived;
  const all = useQuery({
    queryKey: ["board-columns", board.id],
    queryFn: () => client.boardColumns(board.id),
    enabled: canArrange,
  });
  const [retry, setRetry] = useState<Command>();
  const refresh = useBoardRefresh();
  const mutation = useMutation({
    networkMode: "always",
    mutationFn: (command: Command) => client.configureBoard(project.id, command),
    onSuccess: () => {
      setRetry(undefined);
      refresh();
    },
    onError: (error, command) => {
      if (error instanceof ApiError && error.status < 500) {
        setRetry(undefined);
        refresh();
      } else setRetry(command);
    },
  });
  const visible = snapshot.columns.map((column) => column.id);
  const currentOrder = all.data?.filter((column) => !column.archived).map((column) => column.id);
  const arrange =
    canArrange &&
    visible.length > 1 &&
    currentOrder?.join() === visible.join() &&
    !retry &&
    !mutation.isPending;
  const stop = () => {
    const drag = gesture.current;
    if (!drag) return;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    drag.source?.removeAttribute("data-dragging");
    drag.marker?.removeAttribute("data-drop-edge");
    const node = canvas.current;
    node?.removeAttribute("data-gesture");
    if (node?.hasPointerCapture(drag.id)) node.releasePointerCapture(drag.id);
  };
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop();
    };
    window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("keydown", cancel);
      stop();
    };
  }, []);
  const markTarget = (node: HTMLDivElement, drag: Gesture) => {
    const columns = [...node.querySelectorAll<HTMLElement>(columnSelector)].filter(
      (col) => col !== drag.source,
    );
    const next = columns.find((col) => {
      const rect = col.getBoundingClientRect();
      return drag.x < rect.left + rect.width / 2;
    });
    const marker = next ?? columns.at(-1) ?? null;
    if (drag.marker !== marker) drag.marker?.removeAttribute("data-drop-edge");
    drag.marker = marker;
    drag.before = next?.dataset.columnId ?? null;
    if (marker) marker.dataset.dropEdge = next ? "before" : "after";
  };
  const scrollEdge = () => {
    const node = canvas.current,
      drag = gesture.current;
    if (!node || !drag?.source || !drag.active) return;
    const rect = node.getBoundingClientRect();
    const edge = Math.min(56, rect.width * 0.14);
    const delta =
      drag.x < rect.left + edge ? drag.x - rect.left - edge : Math.max(0, drag.x - rect.right + edge);
    if (delta) {
      node.scrollLeft += Math.max(-16, Math.min(16, delta / 3));
      markTarget(node, drag);
    }
    frame.current = requestAnimationFrame(scrollEdge);
  };
  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0 || gesture.current || !(event.target instanceof Element))
      return;
    const target = event.target;
    if (target.closest("button,a,input,select,textarea,[role=button],.shell-task-card")) return;
    const source =
      arrange && target.closest(".board-column-heading > header")
        ? target.closest<HTMLElement>(columnSelector)
        : null;
    if (!source && !target.matches(".shell-board,.shell-column,.board-column-tasks,.shell-column-empty"))
      return;
    gesture.current = {
      id: event.pointerId,
      source,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: event.currentTarget.scrollLeft,
      x: event.clientX,
      active: false,
      version: board.version,
      order: all.data?.map((col) => col.id) ?? [],
      visible,
      before: null,
      marker: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const x = event.clientX - drag.startX,
      y = event.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(x) < 6 && Math.abs(y) < 6) return;
      if (Math.abs(y) > Math.abs(x)) {
        stop();
        return;
      }
      drag.active = true;
      event.currentTarget.dataset.gesture = drag.source ? "column" : "pan";
      if (drag.source) {
        drag.source.dataset.dragging = "";
        frame.current = requestAnimationFrame(scrollEdge);
      }
    }
    drag.x = event.clientX;
    if (drag.source) markTarget(event.currentTarget, drag);
    else event.currentTarget.scrollLeft = drag.scrollLeft - x;
  };
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    const source = drag.source?.dataset.columnId;
    if (source && drag.active && arrange) {
      drag.x = event.clientX;
      markTarget(event.currentTarget, drag);
      const reordered = drag.visible.filter((id) => id !== source);
      reordered.splice(drag.before ? reordered.indexOf(drag.before) : reordered.length, 0, source);
      if (reordered.join() !== drag.visible.join()) {
        // The API requires every column, including archived ones. Keep archived columns in their slots.
        let slot = 0;
        const ids = drag.order.map((id) => (drag.visible.includes(id) ? reordered[slot++]! : id));
        mutation.mutate({
          commandId: crypto.randomUUID(),
          expectedVersion: drag.version,
          payload: { action: "reorderColumns", boardId: board.id, ids },
        });
      }
    }
    stop();
  };
  return (
    <>
      {mutation.isError && (
        <div role="alert" className="shell-message shell-error">
          {explain(mutation.error, tr("Не удалось сохранить порядок колонок. Проверьте связь и повторите."))}
          {retry && (
            <Button variant="outline" onClick={() => mutation.mutate(retry)}>
              {tr("Повторить перестановку")}
            </Button>
          )}
        </div>
      )}
      <div
        ref={canvas}
        className="shell-board"
        aria-label={tr("Доска задач")}
        data-arrange={Boolean(arrange)}
        onPointerDown={begin}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      >
        {children}
      </div>
    </>
  );
}
