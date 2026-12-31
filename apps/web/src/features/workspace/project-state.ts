import { tr } from "@polka/ui/locale";
import type { ProjectSummary } from "@polka/contracts";
export const stateLabels = {
  get late() {
    return tr("Есть просрочка");
  },
  get active() {
    return tr("В работе");
  },
  get planned() {
    return tr("Запланирован");
  },
  get done() {
    return tr("Все задачи готовы");
  },
  get empty() {
    return tr("Нет задач");
  },
} as const;
export type ProjectState = keyof typeof stateLabels;
export function projectState(summary: ProjectSummary | undefined, today: string): ProjectState {
  if (!summary?.total) return "empty";
  if (summary.completed === summary.total) return "done";
  if (summary.firstOpenDue && summary.firstOpenDue < today) return "late";
  return summary.inProgress || summary.completed ? "active" : "planned";
}
export function completion(summary: ProjectSummary | undefined) {
  if (!summary?.total) return 0;
  if (summary.completed === summary.total) return 100;
  return Math.min(99, Math.round((100 * summary.completed) / summary.total));
}
