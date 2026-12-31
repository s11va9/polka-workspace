import { describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { CreateTaskSchema, UpdateTaskSchema, RichDocumentSchema, TaskRef } from "@polka/contracts";
import {
  assertAssignable,
  assertCanFollow,
  checklistCapabilities,
  neededCapabilities,
  parseKey,
} from "../../apps/api/src/modules/tasks/domain/task.js";
// F-009: what the task card accepts, checked without a database.
const paragraph = (text: string, marks?: unknown[]) => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
});
const doc = (...content: unknown[]) => ({ type: "doc", content });
describe("task description", () => {
  it("accepts what the editor produces and drops attributes outside the list", () => {
    const editor = doc(
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "План" }] },
      paragraph("Ссылка", [
        { type: "bold" },
        {
          type: "link",
          attrs: {
            href: "https://polka.test/a",
            target: "_blank",
            rel: "noopener noreferrer nofollow",
            class: null,
          },
        },
      ]),
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "пункт" }] }] },
        ],
      },
      {
        type: "orderedList",
        attrs: { start: 1, type: null },
        content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
      },
      { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "a\n  b" }] },
      { type: "blockquote", content: [paragraph("цитата")] },
      { type: "horizontalRule" },
      {
        type: "paragraph",
        content: [{ type: "text", text: "a" }, { type: "hardBreak" }, { type: "text", text: "b" }],
      },
    );
    const parsed = RichDocumentSchema.parse(editor);
    expect(JSON.stringify(parsed)).not.toContain("noopener");
    expect(parsed.content[1]).toEqual(
      paragraph("Ссылка", [{ type: "bold" }, { type: "link", attrs: { href: "https://polka.test/a" } }]),
    );
  });
  it.each([
    ["a script link", doc(paragraph("x", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]))],
    ["a data link", doc(paragraph("x", [{ type: "link", attrs: { href: "data:text/html,<b>" } }]))],
    ["an unknown node", doc({ type: "image", attrs: { src: "https://polka.test/x.png" } })],
    ["an unknown mark", doc(paragraph("x", [{ type: "textStyle", attrs: { color: "red" } }]))],
    ["raw HTML in place of a document", "<p>Привет</p>"],
    ["NUL in text", doc(paragraph("a\u0000b"))],
    ["a lone surrogate", doc(paragraph("a\ud800b"))],
    [
      "a lone surrogate in href",
      doc(paragraph("x", [{ type: "link", attrs: { href: "https://polka.test/\ud800" } }])),
    ],
    ["an empty text node", doc(paragraph(""))],
    [
      "a list item without a paragraph first",
      doc({ type: "bulletList", content: [{ type: "listItem", content: [{ type: "horizontalRule" }] }] }),
    ],
    ["a heading level outside 1-3", doc({ type: "heading", attrs: { level: 5 }, content: [] })],
    ["a document of another type", { type: "paragraph", content: [] }],
  ])("rejects %s", (_name, value) => {
    expect(RichDocumentSchema.safeParse(value).success).toBe(false);
  });
  it("rejects deep nesting before walking it and keeps the size limit", () => {
    let nested: unknown = paragraph("x");
    for (let i = 0; i < 5000; i++) nested = { type: "blockquote", content: [nested] };
    expect(RichDocumentSchema.safeParse(doc(nested)).success).toBe(false);
    const big = doc(...Array.from({ length: 12 }, () => paragraph("я".repeat(5000))));
    expect(RichDocumentSchema.safeParse(big).success).toBe(false);
    const fits = doc(...Array.from({ length: 9 }, () => paragraph("я".repeat(5000))));
    expect(RichDocumentSchema.safeParse(fits).success).toBe(true);
  });
});
describe("task commands", () => {
  const create = (payload: object) =>
    CreateTaskSchema.safeParse({
      commandId: randomUUID(),
      payload: { projectId: randomUUID(), title: "Т", ...payload },
    });
  it("checks due dates, types, priorities and assignees", () => {
    expect(create({ dueDate: "2026-10-20", type: "bug", priority: "high" }).success).toBe(true);
    expect(create({ dueDate: "2026-02-30" }).success).toBe(false);
    expect(create({ dueDate: "2026-10-20T10:00:00Z" }).success).toBe(false);
    expect(create({ dueDate: "1999-12-31" }).success).toBe(false);
    expect(create({ priority: "urgent" }).success).toBe(false);
    const id = randomUUID();
    expect(create({ assigneeIds: [id, id] }).success).toBe(false);
    expect(create({ assigneeIds: Array.from({ length: 11 }, () => randomUUID()) }).success).toBe(false);
    expect(create({ title: "строка\nвторая" }).success).toBe(false);
  });
  it("clears a due date or description with null", () => {
    const update = (payload: object) =>
      UpdateTaskSchema.safeParse({ commandId: randomUUID(), expectedVersion: 1, payload });
    expect(update({ dueDate: null, description: null }).success).toBe(true);
    expect(update({ status: null }).success).toBe(false);
  });
  it("addresses a task by UUID or key", () => {
    expect(TaskRef.safeParse(randomUUID()).success).toBe(true);
    expect(TaskRef.safeParse("PLK-142").success).toBe(true);
    for (const bad of ["PLK-0", "plk-1", "PLK-01", "PLK", "PLK-1-2", "../PLK-1"])
      expect(TaskRef.safeParse(bad).success).toBe(false);
    expect(parseKey("PLK-142")).toEqual({ prefix: "PLK", number: 142 });
  });
});
describe("task card rules", () => {
  it("separates editing the card from moving it through the workflow", () => {
    expect(neededCapabilities({ status: "done" })).toEqual(["change_status"]);
    expect(neededCapabilities({ dueDate: null })).toEqual(["edit_fields"]);
    expect(neededCapabilities({ title: "Т", status: "doing" })).toEqual(["edit_fields", "change_status"]);
  });
  it("ticking a checklist item needs change_status, also together with other changes (F-010 review)", () => {
    const itemId = randomUUID();
    expect(checklistCapabilities({ action: "update", itemId, done: true })).toEqual(["change_status"]);
    expect(checklistCapabilities({ action: "update", itemId, text: "Пункт" })).toEqual(["edit_fields"]);
    expect(checklistCapabilities({ action: "update", itemId, done: true, text: "Пункт" })).toEqual([
      "edit_fields",
      "change_status",
    ]);
    expect(checklistCapabilities({ action: "add", text: "Пункт" })).toEqual(["edit_fields"]);
    expect(checklistCapabilities({ action: "remove", itemId })).toEqual(["edit_fields"]);
    expect(checklistCapabilities({ action: "reorder", itemIds: [itemId] })).toEqual(["edit_fields"]);
  });
  it("assigns only managers and members who can read the project", () => {
    const access = new Map([
      ["m", { role: "member" as const, capabilities: ["read", "edit_fields"] as const }],
      ["g", { role: "guest" as const, capabilities: [] as const }],
      ["a", { role: "member" as const, capabilities: ["read", "administer"] as const }],
    ]);
    expect(() => assertAssignable(["m", "a"], access)).not.toThrow();
    expect(() => assertAssignable(["g"], access)).toThrow(/участника проекта/);
    expect(() => assertAssignable(["outsider"], access)).toThrow(/участника проекта/);
    expect(() => assertCanFollow(access.get("g"))).toThrow(/участник проекта/);
    expect(() => assertCanFollow(access.get("m"))).not.toThrow();
  });
});
