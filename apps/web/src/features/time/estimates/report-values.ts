import { tr } from "@polka/ui/locale";
export function reportPeriods(timezone: string, now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const part = (type: string) => parts.find((p) => p.type === type)!.value;
    const today = part("year") + "-" + part("month") + "-" + part("day");
    const start = new Date(today + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return [
      { label: tr("Сегодня"), fromDate: today, toDate: today },
      { label: tr("С начала недели"), fromDate: start.toISOString().slice(0, 10), toDate: today },
      { label: tr("С начала месяца"), fromDate: today.slice(0, 8) + "01", toDate: today },
    ];
  } catch {
    // An IANA zone can be incomplete while the user is typing it.
    return [];
  }
}
export function shortDuration(value: string) {
  const seconds = BigInt(value);
  if (seconds === 0n) return tr("0 с");
  return [seconds / 3600n + tr(" ч"), (seconds % 3600n) / 60n + tr(" мин"), (seconds % 60n) + tr(" с")]
    .filter((part) => !part.startsWith("0 "))
    .join(" ");
}
export function sharePercent(value: string, total: string) {
  const denominator = BigInt(total);
  if (!denominator) return 0;
  return Number((BigInt(value) * 10000n) / denominator) / 100;
}
