import { tr } from "@polka/ui/locale";
import { useMemo } from "react";
import { EditorContent, useEditor, ReactNodeViewRenderer } from "@tiptap/react";
import type { JSONContent } from "@tiptap/core";
import { documentExtensions, FileBlock, validateDocumentJSON } from "@polka/document-model";
import { AssetBlock, MediaContext, type DocumentMedia } from "./blocks/asset.js";
import "./blocks/blocks.css";
export function SnapshotPreview({ content, media }: { content: unknown; media: DocumentMedia }) {
  const value = useMemo(() => validateDocumentJSON(content as JSONContent), [content]);
  const editor = useEditor(
    {
      editable: false,
      immediatelyRender: false,
      extensions: [
        ...documentExtensions().filter((e) => e.name !== "fileBlock"),
        FileBlock.extend({
          addNodeView() {
            return ReactNodeViewRenderer(AssetBlock);
          },
        }),
      ],
      content: value,
      editorProps: {
        attributes: { role: "document", "aria-label": tr("Предпросмотр версии"), class: "document-content" },
      },
    },
    [value],
  );
  return (
    <MediaContext.Provider value={media}>
      <section className="document-panel panel">
        <EditorContent editor={editor} />
      </section>
    </MediaContext.Provider>
  );
}
