import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Columns3 } from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import type { Task } from "@polka/contracts";

// Bind to the actual button. Deep visits can restore a cached column before
// the fresh snapshot arrives, and the original element may no longer be mounted.
export function useBoardSpotlight(id: string | undefined) {
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const [highlight, setHighlight] = useState<string>();
  const completed = useRef<string | undefined>(undefined);
  useEffect(() => {
    // A live update can remount a column. Never scroll the user back to an
    // old result after they have already moved on to reading other cards.
    if (!id) {
      completed.current = undefined;
      return;
    }
    if (!target || completed.current === id) return;
    let clear: number | undefined;
    const frame = requestAnimationFrame(() => {
      const card = target.closest<HTMLElement>("[data-task-id]");
      if (!card?.isConnected || card.dataset.taskId !== id) return;
      card.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      target.focus({ preventScroll: true });
      setHighlight(id);
      clear = window.setTimeout(() => {
        completed.current = id;
        setHighlight(undefined);
      }, 2600);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(clear);
      setHighlight(undefined);
    };
  }, [id, target]);
  return { highlight, setTarget };
}

export function BoardJump({ task }: { task: Pick<Task, "id" | "title" | "projectId" | "boardId"> }) {
  const navigate = useNavigate();
  const board = task.boardId;
  if (!board) return null;
  return (
    <Button
      type="button"
      className="board-jump"
      variant="ghost"
      size="icon"
      title={tr("Показать на доске")}
      aria-label={tr("Показать на доске: {0}", task.title)}
      onClick={() =>
        void navigate({ to: "/", search: { project: task.projectId, board, view: "board", focus: task.id } })
      }
    >
      <Columns3 size={16} aria-hidden="true" />
    </Button>
  );
}
