import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type PointerEvent } from "react";

const minWidth = 188;
const maxWidth = 420;
const defaultWidth = 218;
const clamp = (value: number, max = maxWidth) => Math.min(max, Math.max(minWidth, Math.round(value)));

export function useSidebarWidth(subject: string) {
  const key = "polka.sidebar-width." + subject;
  const collapsedKey = "polka.sidebar-collapsed." + subject;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(collapsedKey) === "true";
    } catch {
      return false;
    }
  });
  function toggleCollapsed() {
    setCollapsed(!collapsed);
    try {
      localStorage.setItem(collapsedKey, String(!collapsed));
    } catch {
      /* The preference still applies in this tab. */
    }
  }
  const [preferred, setPreferred] = useState(() => {
    try {
      const stored = Number(localStorage.getItem(key));
      return stored > 0 ? clamp(stored) : defaultWidth;
    } catch {
      return defaultWidth;
    }
  });
  const getMaximum = () => clamp(window.innerWidth - 420);
  const [maximum, setMaximum] = useState(getMaximum);
  useEffect(() => {
    const update = () => setMaximum(getMaximum());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  function save(width: number) {
    setPreferred(clamp(width, maximum));
    try {
      localStorage.setItem(key, String(clamp(width, maximum)));
    } catch {
      /* The width still applies in this tab. */
    }
  }
  const width = clamp(preferred, maximum);
  return {
    width,
    maximum,
    save,
    collapsed,
    toggleCollapsed,
    setWidth: (value: number) => setPreferred(clamp(value, maximum)),
  };
}

export function SidebarResize({ width, maximum, save, setWidth }: ReturnType<typeof useSidebarWidth>) {
  const start = useRef<{ x: number; width: number } | null>(null);
  function finish(event: PointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const value =
      event.type === "pointercancel"
        ? start.current.width
        : start.current.width + event.clientX - start.current.x;
    start.current = null;
    save(value);
  }
  return (
    <div
      className="shell-sidebar-resize"
      role="separator"
      tabIndex={0}
      aria-label={tr("Ширина боковой панели")}
      title={tr("Потяните или используйте клавиши со стрелками")}
      aria-controls="shell-sidebar"
      aria-orientation="vertical"
      aria-valuemin={minWidth}
      aria-valuemax={maximum}
      aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        if (start.current) setWidth(start.current.width + event.clientX - start.current.x);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={() => save(defaultWidth)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 8;
        const next = {
          ArrowLeft: width - step,
          ArrowRight: width + step,
          Home: minWidth,
          End: maximum,
          Enter: defaultWidth,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        save(next);
      }}
    />
  );
}
