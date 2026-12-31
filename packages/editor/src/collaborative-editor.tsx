import { tr } from "@polka/ui/locale";
import { ShadcnButton as VideoButton } from "@polka/ui/shadcn";
import { useEffect, useState, useRef } from "react";
import { EditorContent, useEditor, ReactNodeViewRenderer, NodeViewWrapper } from "@tiptap/react";
import {
  documentExtensions,
  EDITOR_SCHEMA_VERSION,
  Embed,
  FileBlock,
  BlockIdentity,
  captureDocumentAnchor,
  captureRelativeDocumentAnchor,
  documentAnchorContext,
  resolveDocumentAnchor,
} from "@polka/document-model";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { ReplaceStep } from "@tiptap/pm/transform";
import Collaboration from "@tiptap/extension-collaboration";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import DragHandle from "@tiptap/extension-drag-handle";
import { StableDetails } from "./blocks/details.js";
import { BlockToolbar } from "./blocks/toolbar.js";
import "./blocks/blocks.css";
import { AssetBlock, MediaContext, type DocumentMedia } from "./blocks/asset.js";
export type DocumentSelection = { start: string; end: string; contentSeq: string; text: string };
export type RevealCommentAnchor = { start: string; end: string; requestId: string };
const encoded = (value: Uint8Array) => btoa(String.fromCharCode(...value));
const decoded = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
type Session = { document: Y.Doc; provider: HocuspocusProvider };
const messageLabels = {
  get loading() {
    return tr("Подключаем документ…");
  },
  get locked() {
    return tr("Доступ к документу закрыт. Обновите страницу после восстановления доступа.");
  },
  get reconnecting() {
    return tr("Нет связи с редактором. Восстанавливаем подключение…");
  },
};
const statusLabels = {
  get connecting() {
    return tr("Подключение…");
  },
  get saving() {
    return tr("Сохраняем…");
  },
  get confirming() {
    return tr("Подтверждаем запись…");
  },
  get saved() {
    return tr("Сохранено");
  },
  get unconfirmed() {
    return tr("Не удалось подтвердить сохранение");
  },
  get offline() {
    return tr("Нет связи. Изменения остаются в этой вкладке");
  },
  get locked() {
    return tr("Доступ к документу закрыт. Текст остался в этой вкладке");
  },
};
export function CollaborativeEditor({
  pageId,
  url,
  getToken,
  credentialVersion,
  readOnly = false,
  showHeading = true,
  container,
  media,
  attachments,
  onSaveState,
  onPendingChange,
  onRecoverText,
  onCommentSelection,
  revealComment,
}: {
  pageId: string;
  url: string;
  getToken: () => Promise<string>;
  credentialVersion: number;
  readOnly?: boolean;
  showHeading?: boolean;
  container?: React.RefObject<HTMLDivElement | null>;
  media?: DocumentMedia;
  onSaveState?: (saved: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onRecoverText?: (text: string) => void;
  onCommentSelection?: (selection: DocumentSelection | null) => void;
  revealComment?: RevealCommentAnchor | null;
  attachments?: (insert: (id: string, kind: "file" | "image") => void) => React.ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    setSession(null);
    const document = new Y.Doc();
    const endpoint = new URL(url);
    endpoint.searchParams.set("editorSchema", EDITOR_SCHEMA_VERSION);
    const provider = new HocuspocusProvider({
      url: endpoint.href,
      name: pageId,
      document,
      token: getToken,
    });
    setSession({ document, provider });
    return () => {
      provider.destroy();
      document.destroy();
    };
  }, [pageId, getToken, url]);
  const previousCredentialVersion = useRef(credentialVersion);
  useEffect(() => {
    if (previousCredentialVersion.current === credentialVersion) return;
    previousCredentialVersion.current = credentialVersion;
    if (session) {
      // Server connections retain their authenticated expiry; replace the socket, not Y.Doc.
      const socket = session.provider.configuration.websocketProvider;
      const reconnect = () => {
        socket.off("disconnect", reconnect);
        void socket.connect();
      };
      if (socket.status === "disconnected") reconnect();
      else {
        // disconnect() closes asynchronously; connect() returns early while status is connected.
        socket.on("disconnect", reconnect);
        socket.disconnect();
      }
      return () => {
        socket.off("disconnect", reconnect);
      };
    }
  }, [session, credentialVersion]);
  return session ? (
    <DocumentConnection
      key={session.document.guid}
      session={session}
      readOnly={readOnly}
      showHeading={showHeading}
      {...(media ? { media } : {})}
      {...(attachments ? { attachments } : {})}
      {...(container ? { container } : {})}
      {...(onSaveState ? { onSaveState } : {})}
      {...(onPendingChange ? { onPendingChange } : {})}
      {...(onRecoverText ? { onRecoverText } : {})}
      {...(onCommentSelection ? { onCommentSelection } : {})}
      {...(revealComment ? { revealComment } : {})}
    />
  ) : (
    <p>{"loading"}</p>
  );
}
function DocumentConnection(props: Parameters<typeof DocumentSurface>[0]) {
  const provider = props.session.provider;
  const [ready, setReady] = useState(provider.synced);
  const [message, setMessage] = useState<keyof typeof messageLabels>("loading");
  useEffect(() => {
    const synced = ({ state }: { state: boolean }) => {
      if (state) setReady(true);
    };
    const denied = () => setMessage("locked");
    const disconnected = () => setMessage("reconnecting");
    provider.on("synced", synced);
    provider.on("authenticationFailed", denied);
    provider.on("disconnect", disconnected);
    if (provider.synced) setReady(true);
    return () => {
      provider.off("synced", synced);
      provider.off("authenticationFailed", denied);
      provider.off("disconnect", disconnected);
    };
  }, [provider]);
  // Mount UniqueID only after the CRDT sync, but keep provider/credential recovery alive before it.
  // Once mounted, retain editor/Y.Doc throughout reconnect so unacknowledged edits are not lost.
  return ready ? <DocumentSurface {...props} /> : <p role="status">{messageLabels[message]}</p>;
}
function DocumentSurface({
  session,
  readOnly,
  showHeading,
  container,
  media,
  attachments,
  onSaveState,
  onPendingChange,
  onRecoverText,
  onCommentSelection,
  revealComment,
}: {
  session: Session;
  readOnly: boolean;
  showHeading: boolean;
  container?: React.RefObject<HTMLDivElement | null>;
  media?: DocumentMedia;
  onSaveState?: (saved: boolean) => void;
  onPendingChange?: (pending: boolean) => void;
  onRecoverText?: (text: string) => void;
  onCommentSelection?: (selection: DocumentSelection | null) => void;
  revealComment?: RevealCommentAnchor | null;
  attachments?: (insert: (id: string, kind: "file" | "image") => void) => React.ReactNode;
}) {
  const [status, setStatus] = useState<keyof typeof statusLabels>("connecting"),
    [contentSeq, setContentSeq] = useState<string | null>(null),
    [accessBlocked, setAccessBlocked] = useState(false),
    [serverReadOnly, setServerReadOnly] = useState(session.provider.authorizedScope === "readonly"),
    [hasPending, setHasPending] = useState(false);
  const canWrite = !readOnly && !accessBlocked && !serverReadOnly;
  const pendingText = useRef("");
  const insertAt = useRef<number | null>(null);
  useEffect(() => {
    onSaveState?.(status === "saved");
  }, [status, onSaveState]);
  const editor = useEditor(
    {
      editable: !readOnly,
      onTransaction({ transaction }) {
        if (!transaction.docChanged || !onRecoverText) return;
        if (isChangeOrigin(transaction)) {
          insertAt.current = null;
          return;
        }
        for (const step of transaction.steps) {
          if (!(step instanceof ReplaceStep)) continue;
          const inserted = step.slice.content.textBetween(0, step.slice.content.size, "\n");
          if (step.to === insertAt.current && step.from < step.to) {
            const lastLine = pendingText.current.slice(pendingText.current.lastIndexOf("\n") + 1);
            const removed = Math.min(lastLine.length, step.to - step.from);
            if (removed) pendingText.current = pendingText.current.slice(0, -removed);
          } else if (pendingText.current && step.from !== insertAt.current && inserted) {
            pendingText.current += "\n";
          }
          pendingText.current += inserted;
          insertAt.current = step.from + step.slice.size;
        }
      },
      extensions: [
        ...documentExtensions().filter(
          (extension) => !["allowedEmbed", "fileBlock", "uniqueID", "details"].includes(extension.name),
        ),
        BlockIdentity.configure({
          updateDocument: !readOnly,
          filterTransaction: (transaction) => !isChangeOrigin(transaction),
        }),
        StableDetails,
        FileBlock.extend({
          addNodeView() {
            return ReactNodeViewRenderer(AssetBlock);
          },
        }),
        Embed.extend({
          addNodeView() {
            return ReactNodeViewRenderer(VideoBlock);
          },
        }),
        DragHandle.configure({
          render: () => {
            const handle = document.createElement("button");
            handle.type = "button";
            handle.className = "block-drag-handle";
            handle.textContent = "⠿";
            handle.setAttribute("aria-label", tr("Перетащить блок"));
            return handle;
          },
        }),
        Collaboration.configure({ document: session.document }),
      ],
      editorProps: {
        attributes: {
          "aria-label": tr("Содержимое документа"),
          class: "document-content",
          role: "textbox",
          "aria-multiline": "true",
        },
      },
      immediatelyRender: false,
    },
    [session, readOnly],
  );
  useEffect(() => {
    editor?.setEditable(canWrite);
  }, [editor, canWrite]);
  useEffect(() => {
    if (!editor || !onCommentSelection) return;
    const update = () => {
      if (status !== "saved" || !contentSeq) {
        onCommentSelection(null);
        return;
      }
      try {
        const context = documentAnchorContext(session.document),
          anchor = captureDocumentAnchor(context, editor.state.selection.from, editor.state.selection.to),
          resolved = resolveDocumentAnchor(context, anchor);
        onCommentSelection({
          start: encoded(anchor.start),
          end: encoded(anchor.end),
          contentSeq,
          text: resolved.state === "anchored" ? resolved.text.slice(0, 160) : "",
        });
      } catch {
        onCommentSelection(null);
      }
    };
    editor.on("selectionUpdate", update);
    update();
    return () => {
      editor.off("selectionUpdate", update);
      onCommentSelection(null);
    };
  }, [editor, session, status, contentSeq, onCommentSelection]);
  useEffect(() => {
    if (!editor || !revealComment) return;
    try {
      const context = documentAnchorContext(session.document),
        anchor = captureRelativeDocumentAnchor(
          context,
          decoded(revealComment.start),
          decoded(revealComment.end),
        ),
        resolved = resolveDocumentAnchor(context, anchor);
      if (resolved.state === "anchored")
        editor.chain().setTextSelection({ from: resolved.from, to: resolved.to }).focus().run();
    } catch {
      /* Source may have changed since the last authorized read. */
    }
  }, [editor, session, revealComment]);
  useEffect(() => {
    let pending: string | null = null;
    let dirty = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const requestBarrier = () => {
      if (pending || session.provider.hasUnsyncedChanges || !session.provider.synced) return;
      pending = crypto.randomUUID();
      session.provider.sendStateless(JSON.stringify({ type: "barrier", id: pending }));
      clearTimeout(timer);
      timer = setTimeout(() => {
        pending = null;
        requestBarrier();
      }, 2000);
    };
    const changed = (_bytes: Uint8Array, _origin: unknown, _doc: Y.Doc, transaction: Y.Transaction) => {
      // Initial sync and edits received from a peer need a fresh sequence for
      // comment anchors. Only this tab's edits can be lost when navigating.
      // On an entirely new page ProseMirror may materialise its single
      // empty paragraph. Never exempt a deletion, a non-empty insertion,
      // or any change to an already populated Y.Doc.
      const root = session.document.getXmlFragment("default");
      const first = transaction.beforeState.size === 0 && root.length === 1 ? root.get(0) : undefined;
      const initialParagraph =
        first instanceof Y.XmlElement &&
        first.nodeName === "paragraph" &&
        first.length === 0 &&
        transaction.deleteSet.clients.size === 0;
      if (transaction.local && !initialParagraph) {
        dirty = true;
        onPendingChange?.(true);
        setHasPending(true);
      }
      pending = null;
      setStatus(dirty ? "saving" : "confirming");
      clearTimeout(timer);
      timer = setTimeout(requestBarrier, 350);
    };
    const synced = ({ state }: { state: boolean }) => {
      if (state) {
        setStatus("confirming");
        requestBarrier();
      }
    };
    const unsynced = ({ number }: { number: number }) => {
      if (number === 0) {
        clearTimeout(timer);
        timer = setTimeout(requestBarrier, 350);
      }
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const ack = ({ payload }: { payload: string }) => {
      try {
        const result: unknown = JSON.parse(payload);
        if (
          typeof result === "object" &&
          result !== null &&
          "type" in result &&
          "id" in result &&
          result.type === "durable" &&
          result.id === pending &&
          "seq" in result &&
          typeof result.seq === "string" &&
          /^(0|[1-9][0-9]{0,18})$/u.test(result.seq)
        ) {
          setContentSeq(result.seq);
          setStatus("saved");
          dirty = false;
          pendingText.current = "";
          insertAt.current = null;
          onPendingChange?.(false);
          setHasPending(false);
          clearTimeout(timer);
          pending = null;
        }
      } catch {
        setStatus("unconfirmed");
      }
    };
    const disconnected = () => {
      pending = null;
      setStatus("offline");
    };
    const denied = () => {
      pending = null;
      clearTimeout(timer);
      setAccessBlocked(true);
      setStatus("locked");
    };
    const authenticated = ({ scope }: { scope: string }) => {
      setAccessBlocked(false);
      setServerReadOnly(scope === "readonly");
    };
    const closed = ({ event }: { event: { reason?: string } }) => {
      if (["Access revoked", "Document scope changed"].includes(event.reason ?? "")) denied();
      else disconnected();
    };
    window.addEventListener("beforeunload", beforeUnload);
    session.document.on("update", changed);
    session.provider.on("unsyncedChanges", unsynced);
    session.provider.on("synced", synced);
    session.provider.on("stateless", ack);
    session.provider.on("disconnect", disconnected);
    session.provider.on("authenticationFailed", denied);
    session.provider.on("authenticated", authenticated);
    session.provider.on("close", closed);
    if (session.provider.synced) requestBarrier();
    return () => {
      clearTimeout(timer);
      window.removeEventListener("beforeunload", beforeUnload);
      session.document.off("update", changed);
      onPendingChange?.(false);
      if (dirty && pendingText.current) onRecoverText?.(pendingText.current);
      session.provider.off("unsyncedChanges", unsynced);
      session.provider.off("synced", synced);
      session.provider.off("stateless", ack);
      session.provider.off("disconnect", disconnected);
      session.provider.off("authenticationFailed", denied);
      session.provider.off("authenticated", authenticated);
      session.provider.off("close", closed);
    };
  }, [session, onPendingChange, onRecoverText]);
  return (
    <MediaContext.Provider value={media}>
      <section className="panel document-panel">
        <div className="panel-heading">
          {showHeading && (
            <div>
              <h2>{tr("Рабочие заметки команды")}</h2>
              <p>{tr("Один документ для нескольких участников")}</p>
            </div>
          )}
          <span className="save-status" role="status" aria-label={tr("Сохранение документа")}>
            {statusLabels[status]}
          </span>
        </div>
        {(hasPending || accessBlocked) && (
          <div className="document-recovery" role="note">
            <span>
              {tr(
                "Неподтверждённые правки хранятся только в открытой вкладке. После закрытия они могут потеряться.",
              )}
            </span>
            <VideoButton
              size="sm"
              variant="outline"
              onClick={() => {
                if (!editor) return;
                const object = URL.createObjectURL(
                  new Blob([editor.getText()], { type: "text/plain;charset=utf-8" }),
                );
                const link = document.createElement("a");
                link.href = object;
                link.download = "polka-draft.txt";
                link.click();
                setTimeout(() => URL.revokeObjectURL(object), 1000);
              }}
            >
              {tr("Скачать текст из вкладки")}
            </VideoButton>
          </div>
        )}
        {canWrite && <BlockToolbar editor={editor} {...(container ? { container } : {})} />}
        <EditorContent editor={editor} className="document-canvas" />
        {editor &&
          canWrite &&
          attachments?.((id, kind) => {
            if (editor.isEditable)
              editor
                .chain()
                .focus()
                .insertContent({ type: "fileBlock", attrs: { fileId: id, kind } })
                .run();
          })}
        {showHeading && (
          <p className="footnote">
            {tr(
              "«Сохранено» означает подтверждённую запись в базе данных. Пока нет связи, правки остаются в этой вкладке.",
            )}
          </p>
        )}
      </section>
    </MediaContext.Provider>
  );
}

function VideoBlock({ node }: import("@tiptap/react").NodeViewProps) {
  const [active, setActive] = useState(false);
  const id = String(node.attrs.videoId);
  const safe = /^[a-zA-Z0-9_-]{11}$/u.test(id);
  return (
    <NodeViewWrapper className="block-video" contentEditable={false}>
      {safe && active ? (
        <iframe
          title={tr("Видео YouTube")}
          src={`https://www.youtube-nocookie.com/embed/${id}`}
          sandbox="allow-scripts allow-same-origin allow-presentation"
          referrerPolicy="no-referrer"
          allow="fullscreen"
          loading="lazy"
        />
      ) : (
        <VideoButton variant="outline" size="sm" disabled={!safe} onClick={() => setActive(true)}>
          {tr("Загрузить видео YouTube")}
        </VideoButton>
      )}
    </NodeViewWrapper>
  );
}
