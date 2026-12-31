import { exportNotes, type Language } from "@polka/contracts";
// All untrusted CSV strings, including headers and nested JSON, are neutralized before quoting.
export function csvCell(value: unknown) {
  let text =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  if (typeof value !== "number" && /^[\s\u0000-\u001f\u007f\ufeff]*[=+\-@]/u.test(text)) text = "'" + text;
  if (/^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function csvLine(values: unknown[]) {
  return values.map(csvCell).join(",") + "\r\n";
}
type Node = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type?: string }[];
  content?: Node[];
};
const escape = (s: string) => s.replace(/[\\`*_{}[\]<>#|]/gu, "\\$&");
// No raw HTML, href/embedding URLs, attachment metadata or cached private reference labels.
// Rich block structure is kept; intentionally unsupported blocks get a visible safe placeholder.
export function markdownDocument(value: unknown, language: Language = "ru") {
  const warnings = new Set<string>();
  function render(n: Node, depth = 0): string {
    if (depth > 32) throw new Error("export_document_depth");
    if (n.type === "text") {
      let s = escape(n.text ?? "");
      for (const mark of n.marks ?? []) {
        if (!["bold", "italic", "strike"].includes(mark.type ?? ""))
          warnings.add(exportNotes.formatting[language]);
        if (mark.type === "bold") s = "**" + s + "**";
        if (mark.type === "italic") s = "*" + s + "*";
        if (mark.type === "strike") s = "~~" + s + "~~";
      }
      return s;
    }
    if (["fileBlock", "allowedEmbed"].includes(n.type ?? "")) {
      warnings.add(exportNotes.attachments[language]);
      return (
        "\n[" + { ru: "Вложенный ресурс", en: "Embedded resource", "zh-CN": "嵌入资源" }[language] + "]\n"
      );
    }
    const children = (n.content ?? []).map((x) => render(x, depth + 1)).join("");
    switch (n.type) {
      case "doc":
        return children;
      case "paragraph":
        return children + "\n\n";
      case "heading":
        return "#".repeat(Math.max(1, Math.min(6, Number(n.attrs?.level) || 1))) + " " + children + "\n\n";
      case "hardBreak":
        return "  \n";
      case "horizontalRule":
        return "\n---\n\n";
      case "bulletList":
      case "orderedList":
      case "taskList":
        return children + "\n";
      case "listItem":
        return "- " + children.trim().replaceAll("\n", "\n  ") + "\n";
      case "taskItem":
        return (
          "- [" + (n.attrs?.checked ? "x" : " ") + "] " + children.trim().replaceAll("\n", "\n  ") + "\n"
        );
      case "blockquote":
        return (
          children
            .trim()
            .split("\n")
            .map((s) => "> " + s)
            .join("\n") + "\n\n"
        );
      case "codeBlock": {
        const raw = (n.content ?? []).map((x) => x.text ?? "").join("");
        const fence = "`".repeat(Math.max(3, ...[...raw.matchAll(/`+/gu)].map((m) => m[0].length + 1)));
        return fence + "\n" + raw + "\n" + fence + "\n\n";
      }
      case "details":
      case "detailsSummary":
      case "detailsContent":
      case "callout":
        return children + "\n";
      case "table":
        warnings.add(exportNotes.tables[language]);
        return children + "\n";
      case "tableRow":
        return children + "\n";
      case "tableCell":
      case "tableHeader":
        return children.trim() + " | ";
      default:
        warnings.add(exportNotes.formatting[language]);
        return children;
    }
  }
  return { text: render(value as Node).trim() + "\n", warnings: [...warnings] };
}
export const taskColumns = [
  "id",
  "key",
  "title",
  "status",
  "priority",
  "type",
  "parentId",
  "boardId",
  "columnId",
  "startDate",
  "dueDate",
  "milestone",
  "description",
  "assignees",
  "checklist",
  "fields",
] as const;

// ISO dates, IDs and nested JSON remain portable. Display labels never apply
// to user titles, free-form descriptions, property names or custom values.
const taskLabels = {
  en: {
    id: "ID",
    key: "Key",
    title: "Task",
    status: "Status",
    priority: "Priority",
    type: "Type",
    parentId: "Parent (ID)",
    boardId: "Board (ID)",
    columnId: "Column (ID)",
    startDate: "Start date",
    dueDate: "Due date",
    milestone: "Milestone",
    description: "Description",
    assignees: "Assignees (IDs)",
    checklist: "Checklist (JSON)",
    fields: "Fields (JSON)",
  },
  ru: {
    id: "ID",
    key: "Ключ",
    title: "Задача",
    status: "Статус",
    priority: "Приоритет",
    type: "Тип",
    parentId: "Родитель (ID)",
    boardId: "Доска (ID)",
    columnId: "Колонка (ID)",
    startDate: "Начало",
    dueDate: "Срок",
    milestone: "Веха",
    description: "Описание",
    assignees: "Исполнители (ID)",
    checklist: "Чек-лист (JSON)",
    fields: "Поля (JSON)",
  },
  "zh-CN": {
    id: "ID",
    key: "编号",
    title: "任务",
    status: "状态",
    priority: "优先级",
    type: "类型",
    parentId: "父任务 ID",
    boardId: "看板 ID",
    columnId: "列 ID",
    startDate: "开始日期",
    dueDate: "截止日期",
    milestone: "里程碑",
    description: "描述",
    assignees: "负责人 ID",
    checklist: "检查清单 (JSON)",
    fields: "字段 (JSON)",
  },
} satisfies Record<Language, Record<(typeof taskColumns)[number], string>>;

const recordLabels = {
  en: { id: "ID", pageId: "Page ID", title: "Title", version: "Version" },
  ru: { id: "ID", pageId: "ID страницы", title: "Название", version: "Версия" },
  "zh-CN": { id: "ID", pageId: "页面 ID", title: "标题", version: "版本" },
};

const values = {
  en: {
    status: { todo: "To do", doing: "In progress", done: "Done" },
    priority: { none: "No priority", low: "Low", medium: "Medium", high: "High" },
    type: { task: "Task", bug: "Bug", feature: "Improvement" },
    boolean: { true: "Yes", false: "No" },
  },
  ru: {
    status: { todo: "К выполнению", doing: "В работе", done: "Готово" },
    priority: { none: "Без приоритета", low: "Низкий", medium: "Средний", high: "Высокий" },
    type: { task: "Задача", bug: "Ошибка", feature: "Улучшение" },
    boolean: { true: "Да", false: "Нет" },
  },
  "zh-CN": {
    status: { todo: "待办", doing: "进行中", done: "已完成" },
    priority: { none: "无优先级", low: "低", medium: "中", high: "高" },
    type: { task: "任务", bug: "缺陷", feature: "改进" },
    boolean: { true: "是", false: "否" },
  },
};

export function exportLabels(kind: "project" | "database", language: Language) {
  return kind === "project"
    ? { columns: taskLabels[language], values: values[language] }
    : { columns: recordLabels[language], values: { boolean: values[language].boolean } };
}

export function csvValue(language: Language, column: string, value: unknown) {
  if (typeof value === "boolean") return values[language].boolean[value ? "true" : "false"];
  if (column === "description") return markdownDocument(value ?? { type: "doc" }, language).text;
  if (column === "status" || column === "priority" || column === "type") {
    const labels: Record<string, string> = values[language][column];
    if (typeof value === "string" && Object.hasOwn(labels, value)) return labels[value];
  }
  return value;
}
