import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, useId } from "react";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  ShadcnInput as Input,
} from "@polka/ui/shadcn";
import { safeLink, youtubeVideoId } from "@polka/document-model";
import { applyBlock, blockCommands, moveBlock, type BlockCommand } from "./commands.js";
type Slash = { from: number; to: number; query: string };
export function BlockToolbar({
  editor,
  container,
}: {
  editor: Editor | null;
  container?: React.RefObject<HTMLDivElement | null>;
}) {
  const menuId = useId();
  const [slash, setSlash] = useState<Slash | null>(null),
    [index, setIndex] = useState(0),
    [revision, setRevision] = useState(0),
    [dialog, setDialog] = useState<"link" | "embed" | null>(null),
    [value, setValue] = useState(""),
    [error, setError] = useState("");
  const current = useRef<{ slash: Slash | null; index: number }>({ slash, index }),
    dismissed = useRef<string | null>(null);
  current.current = { slash, index };
  const matches = blockCommands.filter((item) =>
    `${item.label} ${item.keywords}`.toLowerCase().includes(slash?.query.toLowerCase() ?? ""),
  );
  const submit = (id: BlockCommand) => {
    if (editor) applyBlock(editor, id, current.current.slash ?? undefined);
    dismissed.current = null;
    setSlash(null);
  };
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      setRevision((v) => v + 1);
      const { $from, empty } = editor.state.selection;
      const prefix = $from.parent.textBetween(0, $from.parentOffset, "", "\ufffc");
      const found = empty && $from.parent.type.name === "paragraph" && /^\/[^/\n]{0,32}$/u.test(prefix);
      if (found && dismissed.current !== `${$from.start()}:${prefix}`) {
        const next = { from: $from.start(), to: $from.pos, query: prefix.slice(1) };
        setSlash((prev) => {
          if (prev?.query !== next.query) setIndex(0);
          return next;
        });
      } else {
        setSlash(null);
        if (!found) dismissed.current = null;
      }
    };
    const key = new PluginKey("polka-block-menu");
    editor.registerPlugin(
      new Plugin({
        key,
        props: {
          handleKeyDown(_view, event) {
            if (!editor.isEditable || event.isComposing) return false;
            if (
              (event.metaKey || event.ctrlKey) &&
              event.shiftKey &&
              ["ArrowUp", "ArrowDown"].includes(event.key)
            ) {
              event.preventDefault();
              moveBlock(editor, event.key === "ArrowUp" ? -1 : 1);
              return true;
            }
            const active = current.current;
            if (!active.slash) return false;
            const choices = blockCommands.filter((item) =>
              `${item.label} ${item.keywords}`.toLowerCase().includes(active.slash!.query.toLowerCase()),
            );
            if (["ArrowUp", "ArrowDown"].includes(event.key)) {
              event.preventDefault();
              setIndex(
                (n) =>
                  (n + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % Math.max(choices.length, 1),
              );
              return true;
            }
            if (event.key === "Enter" && choices.length) {
              event.preventDefault();
              applyBlock(editor, choices[active.index % choices.length]!.id, active.slash);
              setSlash(null);
              return true;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              dismissed.current = `${active.slash.from}:/${active.slash.query}`;
              setSlash(null);
              return true;
            }
            return false;
          },
        },
      }),
      (plugin, plugins) => [plugin, ...plugins],
    );
    editor.on("selectionUpdate", update);
    editor.on("update", update);
    editor.on("transaction", update);
    update();
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("update", update);
      editor.off("transaction", update);
      editor.unregisterPlugin(key);
    };
  }, [editor]);
  useEffect(() => {
    if (!editor) return;
    if (slash && matches.length) {
      editor.view.dom.setAttribute("aria-controls", menuId);
      editor.view.dom.setAttribute("aria-activedescendant", `${menuId}-${index % matches.length}`);
    } else {
      editor.view.dom.removeAttribute("aria-controls");
      editor.view.dom.removeAttribute("aria-activedescendant");
    }
  }, [editor, slash, index, matches.length, menuId]);
  if (!editor) return null;
  return (
    <>
      <div
        className="block-toolbar"
        role="toolbar"
        aria-label={tr("Форматирование документа")}
        data-revision={revision}
      >
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
            {tr("Вставить блок ▾")}
          </DropdownMenuTrigger>
          <DropdownMenuContent {...(container ? { container } : {})} className="block-dropdown">
            <DropdownMenuGroup>
              {blockCommands.map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => submit(item.id)}>
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr("Жирный")}
          aria-pressed={editor.isActive("bold")}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <b>B</b>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr("Курсив")}
          aria-pressed={editor.isActive("italic")}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <i>I</i>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr("Зачёркнутый")}
          aria-pressed={editor.isActive("strike")}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          S̶
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setValue("");
            setError("");
            setDialog("link");
          }}
        >
          {tr("Ссылка")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setValue("");
            setError("");
            setDialog("embed");
          }}
        >
          {tr("Видео")}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr("Переместить блок вверх")}
          onClick={() => moveBlock(editor, -1)}
        >
          ↑
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr("Переместить блок вниз")}
          onClick={() => moveBlock(editor, 1)}
        >
          ↓
        </Button>
        {editor.isActive("table") && (
          <>
            <Button variant="ghost" size="sm" onClick={() => editor.chain().focus().addRowAfter().run()}>
              {tr("+ Строка")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => editor.chain().focus().addColumnAfter().run()}>
              {tr("+ Столбец")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteRow().run()}>
              {tr("− Строка")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => editor.chain().focus().deleteColumn().run()}>
              {tr("− Столбец")}
            </Button>
          </>
        )}
      </div>
      {slash && (
        <div id={menuId} className="slash-menu" role="listbox" aria-label={tr("Блоки документа")}>
          {matches.length ? (
            matches.map((item, n) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={n === index % matches.length}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => submit(item.id)}
              >
                {item.label}
              </button>
            ))
          ) : (
            <p>{tr("Блок не найден")}</p>
          )}
          <small>{tr("↑↓ выбор · Enter вставить · Esc закрыть")}</small>
        </div>
      )}
      <p className="block-hint">{tr("Новая строка и / — выбрать блок · Ctrl/⌘+Shift+↑↓ — переместить")}</p>
      {dialog && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setDialog(null);
              editor.commands.focus();
            }
          }}
        >
          <DialogContent
            {...(container ? { container } : {})}
            className="block-dialog"
            finalFocus={() => editor.view.dom}
          >
            <DialogHeader>
              <DialogTitle>{dialog === "link" ? tr("Вставить ссылку") : tr("Вставить видео")}</DialogTitle>
              <DialogDescription>
                {dialog === "link"
                  ? tr("Ссылка на страницу или веб-сайт.")
                  : tr("Ссылка YouTube. Видео загружается только после нажатия.")}
              </DialogDescription>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (dialog === "link") {
                  const href = safeLink(value);
                  if (!href) return setError(tr("Укажите безопасную ссылку http, https или mailto."));
                  if (editor.state.selection.empty)
                    editor
                      .chain()
                      .focus()
                      .insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
                      .run();
                  else editor.chain().focus().setLink({ href }).run();
                } else {
                  const videoId = youtubeVideoId(value);
                  if (!videoId) return setError(tr("Укажите ссылку на видео YouTube."));
                  editor.chain().focus().insertContent({ type: "allowedEmbed", attrs: { videoId } }).run();
                }
                setDialog(null);
              }}
            >
              <label>
                {tr("Адрес")}
                <Input value={value} onChange={(e) => setValue(e.target.value)} />
              </label>
              {error && <p role="alert">{error}</p>}
              <Button type="submit">{tr("Вставить")}</Button>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
