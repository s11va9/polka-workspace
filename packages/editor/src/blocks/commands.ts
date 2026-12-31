import { tr } from "@polka/ui/locale";
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
export const blockCommands = [
  {
    id: "paragraph",
    get label() {
      return tr("Текст");
    },
    keywords: "text paragraph",
  },
  {
    id: "h1",
    get label() {
      return tr("Заголовок 1");
    },
    keywords: "heading",
  },
  {
    id: "h2",
    get label() {
      return tr("Заголовок 2");
    },
    keywords: "heading",
  },
  {
    id: "h3",
    get label() {
      return tr("Заголовок 3");
    },
    keywords: "heading",
  },
  {
    id: "bullet",
    get label() {
      return tr("Маркированный список");
    },
    keywords: "bullet list",
  },
  {
    id: "ordered",
    get label() {
      return tr("Нумерованный список");
    },
    keywords: "ordered list",
  },
  {
    id: "task",
    get label() {
      return tr("Чек-лист");
    },
    keywords: "check task todo",
  },
  {
    id: "quote",
    get label() {
      return tr("Цитата");
    },
    keywords: "quote",
  },
  {
    id: "code",
    get label() {
      return tr("Блок кода");
    },
    keywords: "code",
  },
  {
    id: "callout",
    get label() {
      return tr("Выноска");
    },
    keywords: "callout note",
  },
  {
    id: "toggle",
    get label() {
      return tr("Сворачиваемый раздел");
    },
    keywords: "toggle details",
  },
  {
    id: "table",
    get label() {
      return tr("Таблица");
    },
    keywords: "table",
  },
  {
    id: "rule",
    get label() {
      return tr("Разделитель");
    },
    keywords: "divider rule",
  },
] as const;
export type BlockCommand = (typeof blockCommands)[number]["id"];
export function applyBlock(editor: Editor, id: BlockCommand, range?: { from: number; to: number }) {
  if (!editor.isEditable) return false;
  const c = editor.chain().focus();
  if (range) c.deleteRange(range);
  switch (id) {
    case "paragraph":
      return c.clearNodes().setParagraph().run();
    case "h1":
      return c.clearNodes().setHeading({ level: 1 }).run();
    case "h2":
      return c.clearNodes().setHeading({ level: 2 }).run();
    case "h3":
      return c.clearNodes().setHeading({ level: 3 }).run();
    case "bullet":
      return c.toggleBulletList().run();
    case "ordered":
      return c.toggleOrderedList().run();
    case "task":
      return c.toggleTaskList().run();
    case "quote":
      return c.toggleBlockquote().run();
    case "code":
      return c.setCodeBlock().run();
    case "callout":
      return c.wrapIn("callout", { kind: "note" }).run();
    case "toggle":
      return c.setDetails().run();
    case "table":
      return c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    case "rule":
      return c.setHorizontalRule().run();
  }
}
export function moveBlock(editor: Editor, direction: -1 | 1) {
  if (!editor.isEditable) return false;
  const { state, view } = editor;
  const top = state.selection.$from;
  const index = top.index(0),
    neighbour = index + direction;
  if (neighbour < 0 || neighbour >= state.doc.childCount) return false;
  const from = top.depth > 0 ? top.before(1) : state.selection.from,
    node = state.doc.child(index),
    other = state.doc.child(neighbour);
  const insert = direction < 0 ? from - other.nodeSize : from + other.nodeSize;
  const tr = state.tr.delete(from, from + node.nodeSize).insert(insert, node);
  tr.setSelection(TextSelection.near(tr.doc.resolve(insert + 1)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}
