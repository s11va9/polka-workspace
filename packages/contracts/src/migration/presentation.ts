import type { Language } from "../common.ts";
import type { ExportRun } from "./basicexport.schema.ts";

// Persisted warnings also appear in JSON downloads. Keep their wording shared
// with the history view, including jobs created before a language switch.
export const exportNotes = {
  formatting: {
    en: "Some formatting and links were converted to plain text.",
    ru: "Некоторые стили текста и ссылки представлены обычным текстом.",
    "zh-CN": "部分文本样式和链接已转换为纯文本。",
  },
  attachments: {
    en: "Attachments and embedded resources were replaced with placeholders. Private links were omitted.",
    ru: "Вложения и встроенные ресурсы заменены отметками без закрытых ссылок.",
    "zh-CN": "附件和嵌入资源已替换为占位符，不包含私有链接。",
  },
  tables: {
    en: "Markdown tables were saved as lines of text.",
    ru: "Таблицы Markdown сохранены как текстовые строки.",
    "zh-CN": "Markdown 表格已保存为纯文本行。",
  },
  snapshot: {
    en: "Each item was captured separately. Changes during export may appear in some items but not others.",
    ru: "Снимок каждого объекта сделан во время сборки; одновременные изменения разных объектов не образуют единую транзакцию.",
    "zh-CN": "导出时分别为各项创建快照。同时进行的更改可能只体现在部分项目中。",
  },
  project: {
    en: "Includes tasks from all active boards, subtasks, fields and checklists. Files, discussions and documents are excluded.",
    ru: "Выгружены задачи всех активных досок, подзадачи, поля и чек-листы. Файлы, обсуждения и документы не включены.",
    "zh-CN": "已导出所有活跃看板的任务、子任务、字段和检查清单。文件、讨论和文档不在导出范围内。",
  },
} satisfies Record<string, Record<Language, string>>;

export function exportWarning(message: string, language: Language) {
  const found = Object.values(exportNotes).find((note) => Object.values(note).includes(message));
  return found?.[language] ?? message;
}

const filenames = {
  en: { project: "Polka-tasks", database: "Polka-records", page: "Polka-document" },
  ru: { project: "Полка-задачи", database: "Полка-реестр", page: "Полка-документ" },
  "zh-CN": { project: "波尔卡-任务", database: "波尔卡-记录", page: "波尔卡-文档" },
};

// Only fixed labels, ISO dates and validated run IDs appear in download names.
export function exportFilename(run: Pick<ExportRun, "target" | "language" | "createdAt" | "id">) {
  const stem = filenames[run.language][run.target.kind];
  const extension = run.target.format === "markdown" ? "md" : run.target.format;
  return `${stem}-${run.createdAt.slice(0, 10)}-${run.id.slice(0, 8)}.${extension}`;
}
