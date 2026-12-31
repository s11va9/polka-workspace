import { tr } from "@polka/ui/locale";
import type { NumberTotal } from "@polka/contracts";
import { formatNumberTotal } from "./numbers.js";
import "./summaries.css";
export function NumberTotals({
  items,
  reserve = false,
}: {
  items: NumberTotal[] | undefined;
  reserve?: boolean;
}) {
  if (!items?.length)
    return reserve ? (
      <div className="board-number-totals" aria-hidden="true">
        &nbsp;
      </div>
    ) : null;
  const line = (item: NumberTotal) => (
    <span title={tr("{0}: {1} ({2} значений)", item.name, item.sum, item.values)} key={item.fieldId}>
      {item.name}: <strong>{formatNumberTotal(item.sum)}</strong>
    </span>
  );
  return items.length === 1 ? (
    <div className="board-number-totals" aria-label={tr("Суммы числовых стикеров")}>
      Σ {line(items[0]!)}
    </div>
  ) : (
    <details className="board-number-totals" aria-label={tr("Суммы числовых стикеров")}>
      <summary>
        Σ {items.length} {tr("числовых поля")}
      </summary>
      <div>{items.map(line)}</div>
    </details>
  );
}
