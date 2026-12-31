import type { FieldDefinition, Language } from "@polka/contracts";
// History is rendered from the stored audit data. Translate only system labels,
// before composing the plain text. A task title or a checklist item may contain
// the same text as any label and must never be treated as a translation key.
type Label = Record<Language, string>;
const label = (ru: string, en: string, zh: string): Label => ({ ru, en, "zh-CN": zh });
const labels = {
  title: label("Название", "Title", "标题"),
  status: label("Статус", "Status", "状态"),
  type: label("Тип", "Type", "类型"),
  priority: label("Приоритет", "Priority", "优先级"),
  startDate: label("Начало", "Start", "开始日期"),
  milestone: label("Веха", "Milestone", "里程碑"),
  dueDate: label("Срок", "Due date", "截止日期"),
  description: label("Описание", "Description", "描述"),
  assignees: label("Исполнители", "Assignees", "负责人"),
  followers: label("Наблюдатели", "Followers", "关注者"),
  fields: label("Поля", "Fields", "字段"),
  checklist: label("Чек-лист", "Checklist", "检查清单"),
  completionPolicy: label("Завершение родителя", "Parent completion", "父任务完成条件"),
  state: label("Хранение", "Storage", "存储状态"),
  cover: label("Обложка", "Cover", "封面"),
  boardName: label("Доска", "Board", "看板"),
  columnName: label("Колонка", "Column", "列"),
  placementOrder: label("Порядок", "Order", "顺序"),
};
const names: Record<string, Label> = {
  todo: label("К выполнению", "To do", "待办"),
  doing: label("В работе", "In progress", "进行中"),
  done: label("Готово", "Done", "已完成"),
  task: label("Задача", "Task", "任务"),
  bug: label("Ошибка", "Bug", "缺陷"),
  feature: label("Улучшение", "Improvement", "改进"),
  none: label("Без приоритета", "No priority", "无优先级"),
  low: label("Низкий", "Low", "低"),
  medium: label("Средний", "Medium", "中"),
  high: label("Высокий", "High", "高"),
  block: label("После всей работы", "After all work is complete", "所有工作完成后"),
  allow_open: label("Оставить работу открытой", "Leave remaining work open", "保留未完成的工作"),
  active: label("В работе", "Active", "活跃"),
  archived: label("В архиве", "Archived", "已归档"),
  deleted: label("В корзине", "In trash", "在回收站中"),
};
const item = label("Пункт", "Item", "检查项");
const owner = label("Ответственный: ", "Assignee: ", "负责人：");
const due = label("Срок: ", "Due: ", "截止日期：");
const field = label("Поле", "Field", "字段");
const option = label("Вариант", "Option", "选项");
const member = label("Участник", "Member", "成员");
const yes = label("да", "yes", "是"),
  no = label("нет", "no", "否");

// Keep the pre-localization API representation if the caller omits language.
function date(iso: string, language?: Language) {
  if (!language || language === "zh-CN" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year, month, day] = iso.split("-");
  return language === "en" ? [month, day, year].join("/") : [day, month, year].join(".");
}
const object = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const rich = (v: unknown): string => {
  if (Array.isArray(v)) return v.map(rich).filter(Boolean).join(" ");
  const o = object(v);
  return typeof o.text === "string" ? o.text : rich(o.content ?? []);
};
function format(
  key: string,
  value: unknown,
  fields: readonly FieldDefinition[],
  language?: Language,
): string | null {
  if (value === null || value === undefined) return null;
  const lang = language ?? "ru";
  if (key === "milestone" && language && typeof value === "boolean") return (value ? yes : no)[lang];
  if (typeof value === "string") {
    if (key === "dueDate" || key === "startDate") return date(value.slice(0, 3000), language);
    if (
      ["status", "type", "priority", "completionPolicy", "state"].includes(key) &&
      Object.hasOwn(names, value)
    )
      return names[value]![lang];
    return value.slice(0, 3000);
  }
  if (key === "description") return rich(value).slice(0, 3000) || null;
  if (Array.isArray(value)) {
    if (key === "assignees" || key === "followers")
      return (
        value
          .map((v) => object(v).name)
          .filter((x) => typeof x === "string")
          .join(", ")
          .slice(0, 3000) || null
      );
    if (key === "checklist")
      return (
        value
          .map((v) => {
            const o = object(v);
            const who = object(o.assignee).name;
            return [
              (o.done ? "✓ " : "□ ") + (typeof o.text === "string" ? o.text : item[lang]),
              typeof who === "string" ? owner[lang] + who : "",
              typeof o.dueDate === "string" ? due[lang] + date(o.dueDate, language) : "",
            ]
              .filter(Boolean)
              .join(" · ");
          })
          .join("\n")
          .slice(0, 3000) || null
      );
    if (key === "fields")
      return (
        value
          .map((v) => {
            const o = object(v);
            const f = fields.find((f) => f.id === o.fieldId);
            if (!f) return field[lang];
            let x = o.value;
            if (f.type === "select" || f.type === "multiselect" || f.type === "sprint")
              x = (Array.isArray(x) ? x : [x])
                .map((id) => f.options.find((p) => p.id === id)?.label ?? option[lang])
                .join(", ");
            if (f.type === "person") x = object(o.person).name ?? member[lang];
            return (
              f.name +
              (lang === "zh-CN" ? "：" : ": ") +
              (typeof x === "boolean" ? (x ? yes : no)[lang] : String(x))
            );
          })
          .join("\n")
          .slice(0, 3000) || null
      );
    if (lang === "zh-CN") return value.length + " 项";
    if (lang === "en") return value.length + (value.length === 1 ? " item" : " items");
    return `${value.length} элементов`;
  }
  return String(value).slice(0, 3000);
}
// Only source-owned semantic fields; no raw relationship IDs, titles or historical target previews.
export function historyChanges(
  before: unknown,
  after: unknown,
  fields: readonly FieldDefinition[],
  language?: Language,
) {
  const b = object(before),
    a = object(after);
  return Object.entries(labels)
    .filter(([key]) => JSON.stringify(b[key]) !== JSON.stringify(a[key]))
    .map(([key, name]) => ({
      field: name[language ?? "ru"],
      before: format(key, b[key], fields, language),
      after: format(key, a[key], fields, language),
    }));
}
