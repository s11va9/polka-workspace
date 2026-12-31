import { currentLanguage, tr } from "@polka/ui/locale";
import { projects } from "./demo-data.js";
export interface ConceptBoard {
  id: string;
  project: string;
  name: string;
  archived: boolean;
}
export function createDemoBoards(): ConceptBoard[] {
  return [
    ...projects.map((p) => ({ id: `${p.id}-main`, project: p.id, name: tr("Основная"), archived: false })),
    { id: "product-release", project: "product", name: tr("Релиз"), archived: false },
  ];
}
// "1 задача", "2 задачи", "5 задач": Russian plural forms for counters in the mock-up.
export function tasksLabel(count: number) {
  const tens = count % 100,
    ones = count % 10;
  const word =
    tens >= 11 && tens <= 14
      ? tr("задач")
      : ones === 1
        ? tr("задача")
        : ones >= 2 && ones <= 4
          ? tr("задачи")
          : tr("задач");
  return `${count} ${word}`;
}
export function boardNameError(boards: ConceptBoard[], project: string, name: string, exceptId?: string) {
  const clean = name.trim();
  if (!clean || clean.length > 48) return tr("Название должно содержать от 1 до 48 символов");
  if (
    boards.some(
      (b) =>
        b.project === project &&
        b.id !== exceptId &&
        b.name.toLocaleLowerCase(currentLanguage()) === clean.toLocaleLowerCase(currentLanguage()),
    )
  )
    return tr("Доска с таким названием уже есть в проекте");
  return "";
}
