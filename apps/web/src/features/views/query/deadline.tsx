import { localDateFormat, tr } from "@polka/ui/locale";
import { useRef } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Popover } from "@polka/ui/shadcn";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
import "./deadline.css";

import { formatShortDate } from "../../shared/format.js";
const fullDate = localDateFormat({ dateStyle: "long", timeZone: "UTC" });

export function QueryDeadline({
  value,
  empty,
  onEmpty,
  onChange,
}: {
  value: string | null;
  empty: boolean;
  onEmpty: () => void;
  onChange: (value: string | null) => void;
}) {
  const portal = useRef<HTMLElement | null>(null);
  const date = value ? new Date(`${value}T12:00:00Z`) : null;
  const summary = value && formatShortDate(value);
  return (
    <div
      className="query-deadline"
      ref={(node) => {
        portal.current = node?.closest<HTMLElement>(".polka-shell") ?? node;
      }}
    >
      <Popover.Root>
        <Popover.Trigger
          type="button"
          className="query-deadline-trigger"
          data-active={Boolean(date) || empty}
          title={date ? tr("Срок до {0}", fullDate.format(date)) : empty ? tr("Без срока") : tr("Срок до")}
        >
          <CalendarDays size={15} aria-hidden="true" />
          <span>
            {empty ? tr("Без срока") : tr("Срок")}
            {summary && (
              <>
                {" "}
                {tr("до")} <time dateTime={value!}>{summary}</time>
              </>
            )}
          </span>
          <ChevronDown size={13} aria-hidden="true" />
        </Popover.Trigger>
        <Popover.Portal container={portal}>
          <Popover.Positioner
            align="start"
            sideOffset={5}
            collisionPadding={8}
            className="query-deadline-positioner"
          >
            <Popover.Popup className="query-deadline-popup" aria-label={tr("Фильтр по сроку")}>
              <TaskDateField label={tr("Срок до")} value={value} onChange={onChange} calendarInline />
              <Popover.Close type="button" className="query-deadline-clear" onClick={onEmpty}>
                {tr("Без срока")}
              </Popover.Close>
              {(value || empty) && (
                <Popover.Close type="button" className="query-deadline-clear" onClick={() => onChange(null)}>
                  {tr("Сбросить")}
                </Popover.Close>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}
