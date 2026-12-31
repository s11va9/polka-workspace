import { test, expect } from "vitest";
import { historyChanges } from "../../apps/api/src/modules/tasks/domain/history.js";
import { assertTaskWritable } from "../../apps/api/src/modules/tasks/domain/task.js";
test("history is semantic, strips raw IDs, and renders text safely", () => {
  expect(historyChanges({ title: "До", status: "todo" }, { title: "После", status: "doing" }, [])).toEqual([
    { field: "Название", before: "До", after: "После" },
    { field: "Статус", before: "К выполнению", after: "В работе" },
  ]);
  expect(historyChanges({ title: "todo" }, { title: "done" }, [])).toEqual([
    { field: "Название", before: "todo", after: "done" },
  ]);
  expect(
    historyChanges(
      null,
      {
        checklist: [
          {
            text: "Проверить",
            done: false,
            assignee: { id: "hidden", name: "Алиса" },
            dueDate: "2026-10-10",
          },
        ],
      },
      [],
    ),
  ).toEqual([
    { field: "Чек-лист", before: null, after: "□ Проверить · Ответственный: Алиса · Срок: 2026-10-10" },
  ]);
  expect(
    historyChanges(null, { linkId: "private", target: { id: "secret", title: "Secret" }, version: 2 }, []),
  ).toEqual([]);
  expect(
    historyChanges(
      null,
      {
        description: {
          type: "doc",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Текст" }] }],
        },
      },
      [],
    ),
  ).toEqual([{ field: "Описание", before: null, after: "Текст" }]);
});
test("history translates only system metadata, never task text, names or dates inside user text", () => {
  const task = {
    title: "В работе",
    columnName: "Готово",
    status: "doing",
    startDate: "2028-02-29",
    milestone: false,
    checklist: [
      {
        text: "Срок: 2028-02-29 · {0}",
        done: true,
        assignee: { name: "Сотрудник" },
        dueDate: "2028-02-29",
      },
    ],
  };
  const english = historyChanges(null, task, [], "en");
  expect(english.map((c) => [c.field, c.after])).toEqual([
    ["Title", "В работе"],
    ["Status", "In progress"],
    ["Start", "02/29/2028"],
    ["Milestone", "no"],
    ["Checklist", "✓ Срок: 2028-02-29 · {0} · Assignee: Сотрудник · Due: 02/29/2028"],
    ["Column", "Готово"],
  ]);
  const chinese = historyChanges(null, task, [], "zh-CN");
  expect(chinese).toContainEqual({
    field: "检查清单",
    before: null,
    after: "✓ Срок: 2028-02-29 · {0} · 负责人：Сотрудник · 截止日期：2028-02-29",
  });
  expect(historyChanges(null, task, [], "ru")).toContainEqual({
    field: "Начало",
    before: null,
    after: "29.02.2028",
  });
  expect(historyChanges(null, task, [])).toContainEqual({
    field: "Начало",
    before: null,
    after: "2028-02-29",
  });
});
test("archive and trash are read-only for ordinary mutations", () => {
  expect(() => assertTaskWritable({ archived: true, deleted: false })).toThrow();
  expect(() => assertTaskWritable({ archived: false, deleted: true })).toThrow();
  expect(() => assertTaskWritable({ archived: false, deleted: false })).not.toThrow();
});
