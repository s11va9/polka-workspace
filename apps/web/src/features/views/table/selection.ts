export const MAX_SELECTION = 100;

export function updateSelection<Row extends { id: string }>(
  current: ReadonlyMap<string, Row>,
  tasks: readonly Row[],
  checked: boolean,
) {
  const next = new Map(current);
  for (const task of tasks) {
    if (!checked) next.delete(task.id);
    else if (next.size < MAX_SELECTION && !next.has(task.id)) next.set(task.id, task);
  }
  return next;
}
