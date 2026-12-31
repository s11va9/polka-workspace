import { useCallback, useRef, type ReactNode, type RefObject } from "react";
import { Popover } from "@polka/ui/shadcn";

// Keep overlays in the active dialog and its theme, outside the scrolling form or card body.
export function usePickerPortal() {
  const portal = useRef<HTMLElement | null>(null);
  const attach = useCallback((node: HTMLElement | null) => {
    portal.current =
      node?.closest<HTMLElement>(".board-create-dialog, .task-card-panel, .task-table-section") ?? node;
  }, []);
  return { portal, attach };
}

export function PickerPopup({
  portal,
  anchor,
  children,
  label,
  initialFocus,
}: {
  portal: RefObject<HTMLElement | null>;
  anchor?: RefObject<HTMLElement | null>;
  children: ReactNode;
  label: string;
  initialFocus?: React.ComponentProps<typeof Popover.Popup>["initialFocus"];
}) {
  return (
    <Popover.Portal container={portal}>
      <Popover.Positioner
        {...(anchor ? { anchor } : {})}
        className="task-picker-positioner"
        sideOffset={5}
        align="start"
        collisionPadding={8}
      >
        <Popover.Popup className="task-picker-popup" aria-label={label} initialFocus={initialFocus}>
          {children}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  );
}
