import { DomainError } from "@polka/kernel";
import type { Capability, ChecklistCommand, UpdateTask } from "@polka/contracts";
// Task card rules (F-009), without infrastructure.
export function assertVersion(actual: number, expected: number) {
  if (actual !== expected)
    throw new DomainError("conflict", 409, "Задача уже изменена. Обновите данные и повторите действие.");
}
export const taskKey = (prefix: string, number: number) => `${prefix}-${number}`;
export function parseKey(key: string) {
  const dash = key.lastIndexOf("-");
  return { prefix: key.slice(0, dash), number: Number(key.slice(dash + 1)) };
}
// Moving through the workflow and editing the card are separate capabilities.
const cardFields = [
  "title",
  "cover",
  "description",
  "type",
  "priority",
  "dueDate",
  "startDate",
  "milestone",
  "assigneeIds",
  "completionPolicy",
  "fields",
] as const;
export function neededCapabilities(change: UpdateTask["payload"]): Capability[] {
  return [
    ...(cardFields.some((field) => change[field] !== undefined) ? (["edit_fields"] as const) : []),
    ...(change.parentId !== undefined ? (["manage_structure"] as const) : []),
    ...(change.status !== undefined ? (["change_status"] as const) : []),
  ];
}
// Ticking a checklist item is a status change; any other change of the list edits fields. A command
// that does both needs both rights.
export function checklistCapabilities(change: ChecklistCommand["payload"]): Capability[] {
  const edits =
    change.action !== "update" ||
    Object.keys(change).some((key) => !["action", "itemId", "done"].includes(key));
  return [
    ...(edits ? (["edit_fields"] as const) : []),
    ...(change.action === "update" && change.done !== undefined ? (["change_status"] as const) : []),
  ];
}
type Access = { role: "manager" | "member" | "guest"; capabilities: readonly Capability[] };
// Assignees do the work: managers and members who can read the project. Only newly added people are
// checked: an assignee who has left stays on the card (shown as inactive) until someone removes them.
export function assertAssignable(added: readonly string[], access: ReadonlyMap<string, Access>) {
  for (const id of added) {
    const person = access.get(id);
    if (!person || person.role === "guest" || !person.capabilities.includes("read"))
      throw new DomainError("assignee_unavailable", 409, "Исполнителем назначают только участника проекта");
  }
}
// Followers learn about changes, so they must be able to read the task.
export function assertCanFollow(access: Access | undefined) {
  if (!access?.capabilities.includes("read"))
    throw new DomainError("conflict", 409, "Наблюдателем может быть только участник проекта");
}

export function assertTaskWritable(row: { archived: boolean; deleted: boolean; board_archived?: boolean }) {
  if (row.archived || row.deleted || row.board_archived)
    throw new DomainError("structure_conflict", 409, "Сначала восстановите задачу или её доску из архива");
}

export function assertDateRange(start: string | null, end: string | null) {
  if (start && (!end || start > end))
    throw new DomainError("invalid_dates", 400, "Начало должно быть не позже срока задачи");
}

export function assertMilestone(start: string | null, end: string | null, milestone: boolean) {
  if (milestone && (!end || (start !== null && start !== end)))
    throw new DomainError("invalid_milestone", 400, "Веха должна иметь срок и занимать один день");
}
