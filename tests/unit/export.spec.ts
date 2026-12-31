import { test, expect } from "vitest";
import {
  csvCell,
  markdownDocument,
  csvValue,
  exportLabels,
  taskColumns,
} from "../../packages/export-runtime/src/format.js";
import { exportNotes, exportWarning, ExportRunSchema } from "@polka/contracts";
import { deliveryLanguage } from "../../packages/identity-port/src/language.js";
test("CSV neutralizes spreadsheet formulas, control/space prefixes, nested content and header names", () => {
  for (const s of ["=1+1", "+cmd", "-cmd", "@SUM(A1)", " \t=1", "\ufeff=1", "\r=1", "\tordinary"])
    expect(csvCell(s)).toContain("'");
  expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  expect(csvCell(-42)).toBe('"-42"');
  expect(csvCell("normal")).toBe('"normal"');
});
test("Markdown preserves headings/checklists/code; omits secret href and file/embed metadata", () => {
  const doc = markdownDocument({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Работа" }] },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: true },
            content: [{ type: "paragraph", content: [{ type: "text", text: "Сделано" }] }],
          },
        ],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "Ссылка",
            marks: [{ type: "link", attrs: { href: "https://secret.invalid/token" } }],
          },
        ],
      },
      { type: "fileBlock", attrs: { filename: "private-name", uploadId: "private-id" } },
      { type: "codeBlock", content: [{ type: "text", text: "```code" }] },
    ],
  });
  expect(doc.text).toContain("## Работа");
  expect(doc.text).toContain("- [x] Сделано");
  expect(doc.text).toContain("````");
  expect(doc.text).not.toMatch(/secret|private-name|private-id/);
  expect(doc.warnings).toHaveLength(2);
});
test("delivery resolves explicit choices before browser hints, then uses the fallback", () => {
  expect(deliveryLanguage()).toBe("en");
  expect(deliveryLanguage(undefined, "zh-CN")).toBe("zh-CN");
  expect(deliveryLanguage({ interface_language: "auto", browser_language: null }, "ru")).toBe("ru");
  expect(deliveryLanguage({ interface_language: "auto", browser_language: "zh-CN" }, "ru")).toBe("zh-CN");
  expect(deliveryLanguage({ interface_language: "en", browser_language: "zh-CN" }, "ru")).toBe("en");
  expect(ExportRunSchema.shape.language.parse(undefined)).toBe("ru");
});
test.each([
  ["en", "Embedded resource", "Done", "Improvement", "High", "No"],
  ["ru", "Вложенный ресурс", "Готово", "Улучшение", "Высокий", "Нет"],
  ["zh-CN", "嵌入资源", "已完成", "改进", "高", "否"],
] as const)(
  "localizes %s metadata without rewriting content or exposing private resources",
  (language, placeholder, status, type, priority, no) => {
    const doc = markdownDocument(
      {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "done · 数据 · Текст" }] },
          { type: "fileBlock", attrs: { filename: "sensitive" } },
          { type: "allowedEmbed", attrs: { url: "private" } },
        ],
      },
      language,
    );
    expect(doc.text).toContain("[" + placeholder + "]");
    expect(doc.text).not.toMatch(/sensitive|private/);
    expect(doc.text).toContain("done · 数据 · Текст");
    expect(doc.warnings).toEqual([exportNotes.attachments[language]]);
    for (const note of Object.values(exportNotes))
      for (const value of Object.values(note)) expect(exportWarning(value, language)).toBe(note[language]);
    expect(Object.keys(exportLabels("project", language).columns)).toEqual([...taskColumns]);
    expect(csvValue(language, "status", "done")).toBe(status);
    expect(csvValue(language, "type", "feature")).toBe(type);
    expect(csvValue(language, "priority", "high")).toBe(priority);
    expect(csvValue(language, "milestone", false)).toBe(no);
    expect(csvValue(language, "title", "high")).toBe("high");
    expect(csvValue(language, "dueDate", "2028-02-29")).toBe("2028-02-29");
  },
);
