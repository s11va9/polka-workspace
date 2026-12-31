import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
// Synthetic benchmark data is deliberately separate from canonical project tasks.
const rows = Array.from({ length: 10000 }, (_, i) => ({
  id: i,
  title: "Проверка строки " + (i + 1),
  start: i % 22,
  length: 3 + (i % 7),
}));
export function GanttSpike() {
  const ref = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => ref.current,
    estimateSize: () => 40,
    overscan: 8,
  });
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Большой план — лёгкий экран</h2>
          <p>
            Технический прототип: 10 000 синтетических строк. Реальные сроки и зависимости появятся в S08.
          </p>
        </div>
        <span className="pill">10 000 строк</span>
      </div>
      <div className="gantt-scroll" ref={ref} data-testid="gantt-scroll">
        <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index]!;
            return (
              <div
                key={row.id}
                className="gantt-row"
                data-testid="gantt-row"
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: item.size,
                  transform: `translateY(${item.start}px)`,
                }}
              >
                <span>{row.title}</span>
                <div className="gantt-track">
                  <div
                    className="gantt-bar"
                    style={{ left: row.start * 3 + "%", width: row.length * 3 + "%" }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
