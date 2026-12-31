import { tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import type { Board, Project } from "@polka/contracts";
import { LayoutGrid, ChevronDown, Settings2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@polka/ui/shadcn";
import { BoardManagement } from "./management.js";
export function BoardTab({
  project,
  boards,
  selected,
  onSelect,
  active,
  onActivate,
}: {
  project: Project;
  boards: Board[];
  selected: string;
  onSelect: (id: string) => void;
  active: boolean;
  onActivate: () => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const [manage, setManage] = useState(false);
  const board = boards.find((b) => b.id === selected);
  return (
    <div className="shell-board-tab" ref={host}>
      <DropdownMenu>
        <DropdownMenuTrigger
          openOnHover
          delay={120}
          closeDelay={180}
          render={<button ref={trigger} className={active ? "active" : ""} />}
          onClick={onActivate}
          disabled={!board}
          data-testid="working-board-tab"
        >
          <LayoutGrid size={15} />
          <span>
            {tr("Доска -")} {board?.name ?? "…"}
            {board?.archived ? tr(" · Архив") : ""}
          </span>
          <ChevronDown size={13} />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          container={host}
          className="shell-board-menu shell-board-picker"
          aria-label={tr("Доски проекта")}
          finalFocus={() => (manage ? false : trigger.current)}
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel>{tr("Доски проекта")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={selected} onValueChange={onSelect}>
              {boards
                .filter((b) => !b.archived)
                .map((b) => (
                  <DropdownMenuRadioItem value={b.id} key={b.id} closeOnClick aria-label={b.name}>
                    <span>{b.name}</span>
                    <small>{b.taskCount}</small>
                  </DropdownMenuRadioItem>
                ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setManage(true)}>
            <Settings2 size={15} />
            {tr("Управление досками")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <BoardManagement
        project={project}
        boards={boards}
        selected={selected}
        onSelect={onSelect}
        open={manage}
        onOpenChange={setManage}
      />
    </div>
  );
}
