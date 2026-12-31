import { currentLanguage, tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Paperclip, Download, Trash2, RefreshCw } from "lucide-react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import type {
  Project,
  FileRecord,
  FileUploadIntent,
  FileCompleteIntent,
  FileMutationIntent,
} from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { getRuntimeConfig } from "../../../runtime-config.js";
import { client, explain } from "../../../api.js";
import "./upload.css";
const status: Record<FileRecord["state"], string> = {
  get preparing() {
    return tr("Подготовка");
  },
  get pending() {
    return tr("Ожидает загрузки");
  },
  get completing() {
    return tr("Сохраняется");
  },
  get pending_scan() {
    return tr("Ожидает проверки");
  },
  get scanning() {
    return tr("Проверяется");
  },
  get available() {
    return tr("Готов");
  },
  get quarantined() {
    return tr("Проверка не пройдена");
  },
  get aborting() {
    return tr("Отмена");
  },
  get aborted() {
    return tr("Отменён");
  },
  get deleting() {
    return tr("Удаляется");
  },
  get deleted() {
    return tr("Удалён");
  },
};
const reason = {
  get size() {
    return tr("Не совпал размер");
  },
  get checksum() {
    return tr("Не совпала контрольная сумма");
  },
  get content_type() {
    return tr("Не совпал формат");
  },
  get malware() {
    return tr("Обнаружена угроза");
  },
  get legacy_unverifiable() {
    return tr("Файл загружен старой версией: загрузите заново");
  },
};
type Draft = { file: File; intent: FileUploadIntent; complete?: FileCompleteIntent; id?: string };
type AttachmentProps = {
  taskId?: string;
  pageId?: string;
  project?: Project;
  writable: boolean;
  me: string;
  manage?: boolean;
  onInsert?: (id: string, kind: "file" | "image") => void;
};
export function TaskAttachments(props: { taskId: string; project: Project; writable: boolean; me: string }) {
  return <Attachments {...props} />;
}
export function PageAttachments(props: {
  pageId: string;
  writable: boolean;
  me: string;
  manage: boolean;
  onInsert?: (id: string, kind: "file" | "image") => void;
}) {
  return <Attachments {...props} />;
}
function Attachments({ taskId, pageId, project, writable, me, manage, onInsert }: AttachmentProps) {
  const cache = useQueryClient(),
    input = useRef<HTMLInputElement>(null),
    held = useRef<Draft | null>(null),
    [busy, setBusy] = useState(false),
    [confirmDelete, setConfirmDelete] = useState<string | null>(null),
    [error, setError] = useState(""),
    [progress, setProgress] = useState(0),
    [retry, setRetry] = useState(false),
    [cursor, setCursor] = useState<string | undefined>(),
    commands = useRef(new Map<string, FileMutationIntent>());
  const canAttach = writable && (pageId ? true : project!.capabilities.includes("attach"));
  const queryKey = [pageId ? "page-files" : "task-files", me, pageId ?? taskId, cursor];
  const q = useQuery({
    queryKey,
    queryFn: () => (pageId ? client.pageFiles(pageId, cursor) : client.files(project!.id, taskId, cursor)),
    refetchInterval: 10000,
  });
  const refresh = () => void cache.invalidateQueries({ queryKey: queryKey.slice(0, 3) });
  async function upload(file?: File) {
    setBusy(true);
    setError("");
    setRetry(false);
    try {
      if (file) {
        if (file.size < 1 || file.size > 20 * 1024 * 1024)
          throw new Error(tr("Выберите файл от 1 байта до 20 МиБ"));
        const bytes = await file.arrayBuffer(),
          hash = await crypto.subtle.digest("SHA-256", bytes),
          sha256 = Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
        const known = ["text/plain", "image/png", "image/jpeg", "application/pdf"];
        held.current = {
          file,
          intent: {
            commandId: crypto.randomUUID(),
            payload: {
              projectId: pageId ? null : project!.id,
              taskId: taskId ?? null,
              ...(pageId ? { pageId } : {}),
              filename: file.name,
              contentType: known.includes(file.type)
                ? (file.type as "text/plain" | "image/png" | "image/jpeg" | "application/pdf")
                : "application/octet-stream",
              size: file.size,
              sha256,
            },
          },
        };
      }
      const d = held.current;
      if (!d) return;
      const { pageId: documentId, ...payload } = d.intent.payload;
      const ticket = await client.startUpload({
        ...d.intent,
        payload: { ...payload, ...(documentId ? { pageId: documentId } : {}) },
      });
      d.id = ticket.file.id;
      if (ticket.file.state === "pending") {
        if (!d.complete) {
          const parts = [];
          for (const part of ticket.parts) {
            if (new URL(part.url).origin !== new URL(getRuntimeConfig().uploadURL).origin)
              throw new Error(tr("Адрес хранилища не соответствует настройкам стенда"));
            const start = (part.partNumber - 1) * ticket.partSize;
            const result = await fetch(part.url, {
              method: "PUT",
              body: d.file.slice(start, start + ticket.partSize),
              signal: AbortSignal.timeout(60000),
            });
            if (!result.ok || !result.headers.get("etag"))
              throw new Error(tr("Не удалось передать файл. Повторите загрузку."));
            parts.push({ partNumber: part.partNumber, etag: result.headers.get("etag")! });
            setProgress(
              Math.min(
                100,
                Math.round(((start + Math.min(ticket.partSize, d.file.size - start)) / d.file.size) * 100),
              ),
            );
          }
          d.complete = {
            commandId: crypto.randomUUID(),
            expectedVersion: ticket.file.version,
            payload: { parts },
          };
        }
        await client.completeUpload(ticket.file.id, d.complete);
      } else if (ticket.file.state === "completing" && d.complete)
        await client.completeUpload(ticket.file.id, d.complete);
      else if (!["pending_scan", "scanning", "available"].includes(ticket.file.state))
        throw new Error(tr("Загрузка завершена или отменена. Выберите файл заново."));
      held.current = null;
      setProgress(0);
      refresh();
    } catch (e) {
      setError(explain(e, tr("Не удалось передать файл. Повторите ту же загрузку.")));
      setRetry(Boolean(held.current));
      refresh();
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function mutate(file: FileRecord, kind: "abort" | "delete") {
    setBusy(true);
    setError("");
    const key = kind + ":" + file.id;
    try {
      let command = commands.current.get(key);
      if (!command) {
        command = { commandId: crypto.randomUUID(), expectedVersion: file.version };
        commands.current.set(key, command);
      }
      if (kind === "abort") await client.abortUpload(file.id, command);
      else await client.deleteFile(file.id, command);
      commands.current.delete(key);
      if (held.current?.id === file.id) {
        held.current = null;
        setRetry(false);
        setProgress(0);
      }
      refresh();
    } catch (e) {
      if (e instanceof ApiError && e.code === "conflict") commands.current.delete(key);
      setError(explain(e, tr("Не удалось изменить вложение")));
      refresh();
    } finally {
      setBusy(false);
    }
  }
  async function download(file: FileRecord) {
    setBusy(true);
    setError("");
    try {
      const blob = await client.downloadFile(file.id),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = file.filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setError(explain(e, tr("Не удалось скачать файл")));
      refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="task-attachments" aria-label={tr("Вложения")}>
      <div className="task-card-section-heading">
        <h3>
          <Paperclip size={15} /> {tr("Вложения")}
        </h3>
        {canAttach && (
          <Button variant="outline" disabled={busy || retry} onClick={() => input.current?.click()}>
            {tr("Добавить файл")}
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        aria-label={pageId ? tr("Файл для страницы") : tr("Файл для задачи")}
        hidden
        disabled={!canAttach || busy}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
        }}
      />
      {canAttach && <p className="attachment-hint">{tr("До 20 МиБ · скачивание после проверки")}</p>}
      {busy && <p role="status">{progress ? tr("Загрузка {0}%", progress) : tr("Выполняется…")}</p>}
      {error && (
        <p role="alert" className="attachment-error">
          {error}
        </p>
      )}
      {retry && canAttach && (
        <div className="attachment-actions">
          <Button variant="outline" disabled={busy} onClick={() => void upload()}>
            <RefreshCw size={14} />
            {tr("Повторить ту же загрузку")}
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              held.current = null;
              setRetry(false);
              setProgress(0);
            }}
          >
            {tr("Выбрать другой файл")}
          </Button>
        </div>
      )}
      {q.isPending ? (
        <p role="status">{tr("Загружаем вложения…")}</p>
      ) : q.isError ? (
        <div role="alert">
          <p>{tr("Не удалось получить вложения")}</p>
          <Button variant="outline" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </div>
      ) : (
        <>
          <ul>
            {q.data.files.map((file) => (
              <li key={file.id}>
                <div className="attachment-info">
                  <strong>{file.filename}</strong>
                  <span>
                    {(file.size / 1024).toLocaleString(currentLanguage(), { maximumFractionDigits: 1 })}{" "}
                    {tr("КБ ·")} {status[file.state]}
                  </span>
                  {file.state === "pending_scan" && q.dataUpdatedAt - Date.parse(file.createdAt) > 120000 && (
                    <span className="attachment-error">
                      {tr("Проверка задерживается. Файл пока недоступен. Повторно загружать его не нужно.")}
                    </span>
                  )}
                  {file.rejection && <span className="attachment-error">{reason[file.rejection]}</span>}
                </div>
                <div className="attachment-actions">
                  {file.state === "available" && onInsert && canAttach && (
                    <>
                      {["image/png", "image/jpeg"].includes(file.contentType) && (
                        <Button variant="outline" disabled={busy} onClick={() => onInsert(file.id, "image")}>
                          {tr("Вставить изображение")}
                        </Button>
                      )}
                      <Button variant="outline" disabled={busy} onClick={() => onInsert(file.id, "file")}>
                        {tr("Вставить файл")}
                      </Button>
                    </>
                  )}
                  {file.state === "available" && (
                    <Button
                      variant="ghost"
                      disabled={busy}
                      aria-label={tr("Скачать {0}", file.filename)}
                      onClick={() => void download(file)}
                    >
                      <Download size={15} />
                    </Button>
                  )}
                  {canAttach &&
                    (file.uploadedBy === me || (pageId ? manage : project!.role === "manager")) &&
                    !["aborting", "deleting"].includes(file.state) && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        aria-label={tr("Удалить {0}", file.filename)}
                        aria-expanded={confirmDelete === file.id}
                        onClick={() => setConfirmDelete(confirmDelete === file.id ? null : file.id)}
                      >
                        <Trash2 size={15} />
                      </Button>
                    )}
                </div>
                {confirmDelete === file.id && (
                  <div className="attachment-confirm">
                    <p>{tr("Удалить «{0}»? Восстановить файл из приложения нельзя.", file.filename)}</p>
                    <div className="attachment-actions">
                      <Button variant="outline" autoFocus onClick={() => setConfirmDelete(null)}>
                        {tr("Отмена")}
                      </Button>
                      <Button
                        variant="destructive"
                        disabled={busy}
                        onClick={() => {
                          setConfirmDelete(null);
                          const waiting = [
                            "preparing",
                            "pending",
                            "completing",
                            "pending_scan",
                            "scanning",
                          ].includes(file.state);
                          void mutate(file, waiting ? "abort" : "delete");
                        }}
                      >
                        {tr("Подтвердить удаление")}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!q.data.files.length && (
            <p className="attachment-hint">
              {pageId ? tr("Здесь будут файлы страницы") : tr("Здесь будут файлы задачи")}
            </p>
          )}
          {(cursor || q.data.nextCursor) && (
            <div className="attachment-actions">
              {cursor && (
                <Button variant="ghost" onClick={() => setCursor(undefined)}>
                  {tr("Новые вложения")}
                </Button>
              )}
              {q.data.nextCursor && (
                <Button variant="outline" onClick={() => setCursor(q.data.nextCursor!)}>
                  {tr("Более ранние")}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
