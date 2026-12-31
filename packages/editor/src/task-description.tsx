import { tr } from "@polka/ui/locale";
import { useEffect, useState, useRef } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
const empty = { type: "doc", content: [{ type: "paragraph" }] };
export function TaskDescriptionEditor({
  content,
  onChange,
  editable,
}: {
  content: object | null;
  onChange: (content: JSONContent | null) => void;
  editable: boolean;
}) {
  const localUpdate = useRef(false);
  const host = useRef<HTMLDivElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");
  const [error, setError] = useState("");
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: false,
          protocols: ["http", "https", "mailto"],
          isAllowedUri: (url) => /^(https?:\/\/|mailto:)[^\s\p{Cc}\p{Cs}]+$/iu.test(url),
        },
      }),
    ],
    content: JSON.parse(JSON.stringify(content ?? empty)) as JSONContent,
    editable,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    onUpdate: ({ editor }) => {
      localUpdate.current = true;
      onChange(editor.isEmpty ? null : editor.getJSON());
    },
    editorProps: {
      attributes: {
        class: "task-rich-content",
        role: "textbox",
        "aria-label": tr("Описание задачи"),
        "aria-multiline": "true",
        "aria-placeholder": tr("Добавить описание…"),
      },
      handlePaste(view, event) {
        const text = event.clipboardData?.getData("text/plain");
        if (text === undefined) return false;
        event.preventDefault();
        view.dispatch(view.state.tr.insertText(text));
        return true;
      },
    },
  });
  useEffect(() => {
    editor?.setEditable(editable, false);
  }, [editor, editable]);
  useEffect(() => {
    if (localUpdate.current) {
      localUpdate.current = false;
      return;
    }
    if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(content ?? empty))
      editor.commands.setContent(JSON.parse(JSON.stringify(content ?? empty)) as JSONContent, {
        emitUpdate: false,
      });
  }, [editor, content]);
  if (!editor) return <p>{tr("Открываем описание…")}</p>;
  return (
    <div className="task-rich-editor" ref={host} data-empty={editor.isEmpty} data-editable={editable}>
      {editable && (
        <div className="task-rich-toolbar" role="toolbar" aria-label={tr("Форматирование описания")}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Жирный · Ctrl+B")}
            aria-label={tr("Жирный")}
            aria-pressed={editor.isActive("bold")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <b>B</b>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Курсив · Ctrl+I")}
            aria-label={tr("Курсив")}
            aria-pressed={editor.isActive("italic")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <i>I</i>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Заголовок")}
            aria-label={tr("Заголовок")}
            aria-pressed={editor.isActive("heading", { level: 2 })}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            H2
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Маркированный список")}
            aria-label={tr("Список")}
            aria-pressed={editor.isActive("bulletList")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            • ≡
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Добавить ссылку")}
            aria-label={tr("Ссылка")}
            aria-pressed={editor.isActive("link")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setHref(String(editor.getAttributes("link").href ?? ""));
              setError("");
              setLinkOpen(true);
            }}
          >
            ↗
          </Button>
          <span className="task-rich-toolbar-separator" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Отменить · Ctrl+Z")}
            aria-label={tr("Отменить ввод")}
            disabled={!editor.can().undo()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().undo().run()}
          >
            ↶
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            title={tr("Повторить · Ctrl+Shift+Z")}
            aria-label={tr("Повторить ввод")}
            disabled={!editor.can().redo()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().redo().run()}
          >
            ↷
          </Button>
        </div>
      )}
      <EditorContent editor={editor} />
      <Dialog
        open={linkOpen && editable}
        onOpenChange={(open) => {
          setLinkOpen(open);
          if (!open) editor.commands.focus();
        }}
      >
        <DialogContent container={host.current}>
          <DialogHeader>
            <DialogTitle>{tr("Ссылка в описании")}</DialogTitle>
            <DialogDescription>{tr("Выделите текст и укажите адрес страницы.")}</DialogDescription>
          </DialogHeader>
          <form
            className="task-rich-link-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!/^(https?:\/\/|mailto:)[^\s\p{Cc}\p{Cs}]+$/iu.test(href)) {
                setError(tr("Укажите ссылку http, https или mailto."));
                return;
              }
              editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
              setError("");
              setHref("");
              setLinkOpen(false);
            }}
          >
            <label>
              {tr("Адрес ссылки")}
              <Input
                aria-label={tr("Адрес ссылки")}
                placeholder="https://…"
                value={href}
                onChange={(e) => setHref(e.target.value)}
                autoFocus
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="task-rich-link-actions">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setLinkOpen(false);
                }}
              >
                {tr("Убрать ссылку")}
              </Button>
              <Button type="submit">{tr("Применить ссылку")}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
