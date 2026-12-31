import { currentLanguage, tr } from "@polka/ui/locale";
import { lazy, Suspense, useRef, useState } from "react";
import { History } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DocumentVersionCommandSchema,
  type DocumentVersionCard,
  type DocumentVersionCommand,
  type PageCard,
} from "@polka/contracts";
import type { DocumentMedia } from "@polka/editor";
import { ApiError } from "@polka/api-client";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../../api.js";
import "./versions.css";
const Preview = lazy(() => import("@polka/editor").then((m) => ({ default: m.SnapshotPreview })));
// Manual version names are authored text. Only replace the system prefix added
// to an automatic snapshot, even if a manual title starts with the same words.
function versionName({ name, reason }: DocumentVersionCard) {
  if (reason === "before_restore" && name.startsWith("До восстановления: "))
    return tr("До восстановления: {0}", name.slice("До восстановления: ".length));
  if (reason === "restored" && name.startsWith("Восстановлено: "))
    return tr("Восстановлено: {0}", name.slice("Восстановлено: ".length));
  return name;
}
function readIntent(key: string) {
  try {
    const s = sessionStorage.getItem(key);
    return s ? DocumentVersionCommandSchema.parse(JSON.parse(s)) : null;
  } catch {
    return null;
  }
}
export function PageVersionPanel({
  page,
  me,
  saved,
  media,
  container,
}: {
  page: PageCard;
  me: string;
  saved: boolean;
  media: DocumentMedia;
  container: React.RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [selected, setSelected] = useState<string | null>(null),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState("");
  const storageKey = `polka:document-version:${me}:${page.id}`;
  const [held, setHeld] = useState<DocumentVersionCommand | null>(() => readIntent(storageKey));
  const opener = useRef<HTMLButtonElement | null>(null),
    cache = useQueryClient();
  const q = useQuery({
    queryKey: ["page-versions", me, page.id],
    queryFn: () => client.pageVersions(page.id),
    enabled: open,
  });
  const v = useQuery({
    queryKey: ["page-version", me, page.id, selected],
    queryFn: () => client.pageVersion(page.id, selected!),
    enabled: open && !!selected,
  });
  const [cursor, setCursor] = useState<string | null>(null);
  const more = useQuery({
    queryKey: ["page-versions", me, page.id, cursor],
    queryFn: () => client.pageVersions(page.id, cursor!),
    enabled: open && !!cursor,
  });
  const list = cursor ? more : q;
  const clear = () => {
    setHeld(null);
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      /* In-memory state is still cleared. */
    }
  };
  const mutate = useMutation({
    mutationFn: async (payload: DocumentVersionCommand["payload"] | null) => {
      let intent = held;
      if (!intent) {
        if (!payload) throw new Error(tr("Нет ожидающего действия"));
        const latest = await client.pageVersions(page.id);
        intent = { commandId: crypto.randomUUID(), expectedContentSeq: latest.contentSeq, payload };
        setHeld(intent);
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(intent));
        } catch {
          /* Exact intent remains in this mounted component. */
        }
      }
      return client.editPageVersion(page.id, intent);
    },
    onSuccess: async () => {
      clear();
      setError("");
      setConfirm(false);
      setName("");
      setCursor(null);
      await cache.invalidateQueries({ queryKey: ["page-versions", me, page.id] });
    },
    onError: (reason) => {
      setError(explain(reason, tr("Не удалось подтвердить действие. Повторите его с тем же запросом.")));
      if (reason instanceof ApiError && reason.status >= 400 && reason.status < 500) clear();
    },
  });
  const run = (payload: DocumentVersionCommand["payload"] | null) => {
    setError("");
    mutate.mutate(payload);
  };
  return (
    <>
      <Button variant="ghost" size="sm" ref={opener} onClick={() => setOpen(true)}>
        <History size={15} /> {tr("История")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={container}
          finalFocus={opener}
          className="page-version-dialog"
          data-empty={list.isSuccess && !list.data.versions.length && !cursor && !selected}
        >
          <DialogHeader>
            <DialogTitle>{tr("История страницы")}</DialogTitle>
            <DialogDescription>
              {tr("Просмотрите прежние версии. Восстановление сохранит текущий текст в истории.")}
            </DialogDescription>
          </DialogHeader>
          {page.canEdit && (
            <form
              className="page-version-create"
              onSubmit={(e) => {
                e.preventDefault();
                run({ action: "snapshot", name: name.trim() });
              }}
            >
              <Input
                aria-label={tr("Название версии")}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tr("Например, согласовано командой")}
              />
              <Button
                variant="outline"
                disabled={!saved || !name.trim() || mutate.isPending || !!held}
                type="submit"
              >
                {tr("Сохранить версию")}
              </Button>
            </form>
          )}
          {page.canEdit && !saved && (
            <p className="page-muted">{tr("Дождитесь сохранения текста перед действием с версией.")}</p>
          )}
          {error && <p role="alert">{error}</p>}
          {held && (
            <div className="page-version-held">
              <p>{tr("Действие ещё не подтверждено.")}</p>
              <Button
                variant="outline"
                disabled={mutate.isPending || !page.canEdit}
                onClick={() => run(null)}
              >
                {tr("Повторить действие")}
              </Button>
            </div>
          )}
          {list.isPending ? (
            <p role="status">{tr("Загружаем историю…")}</p>
          ) : list.isError ? (
            <div role="alert">
              <p>{tr("История недоступна")}</p>
              <Button variant="outline" onClick={() => void list.refetch()}>
                {tr("Повторить")}
              </Button>
            </div>
          ) : !list.data.versions.length && !cursor && !selected ? (
            <p className="page-muted">{tr("Сохранённых версий пока нет.")}</p>
          ) : (
            <div className="page-version-grid">
              <div className="page-version-list">
                {!list.data.versions.length && (
                  <p className="page-muted">{tr("Сохранённых версий пока нет.")}</p>
                )}
                {list.data.versions.map((item) => (
                  <Button
                    key={item.id}
                    variant={selected === item.id ? "secondary" : "ghost"}
                    aria-pressed={selected === item.id}
                    onClick={() => {
                      setSelected(item.id);
                      setConfirm(false);
                    }}
                  >
                    <span>
                      {versionName(item)}
                      <small>{new Date(item.createdAt).toLocaleString(currentLanguage())}</small>
                    </span>
                  </Button>
                ))}
                {cursor && (
                  <Button variant="link" onClick={() => setCursor(null)}>
                    {tr("К новым версиям")}
                  </Button>
                )}
                {list.data.nextCursor && (
                  <Button variant="outline" onClick={() => setCursor(list.data.nextCursor)}>
                    {tr("Ранее")}
                  </Button>
                )}
              </div>
              <div className="page-version-preview">
                {!selected ? (
                  <p className="page-muted">{tr("Выберите версию для просмотра.")}</p>
                ) : v.isPending ? (
                  <p role="status">{tr("Открываем версию…")}</p>
                ) : v.isError ? (
                  <p role="alert">{tr("Версия недоступна")}</p>
                ) : (
                  <>
                    <h3>{versionName(v.data)}</h3>
                    <Suspense fallback={<p role="status">{tr("Открываем текст…")}</p>}>
                      <Preview key={v.data.id} content={v.data.content} media={media} />
                    </Suspense>
                    {page.canEdit && !confirm && (
                      <Button
                        variant="outline"
                        disabled={!saved || mutate.isPending || !!held}
                        onClick={() => setConfirm(true)}
                      >
                        {tr("Восстановить эту версию")}
                      </Button>
                    )}
                    {confirm && (
                      <div className="page-version-confirm">
                        <p>
                          {tr("Текущий текст сохранится отдельной версией. Восстановить выбранный текст?")}
                        </p>
                        <Button
                          disabled={!saved || mutate.isPending || !!held}
                          onClick={() => run({ action: "restore", snapshotId: selected })}
                        >
                          {tr("Подтвердить восстановление")}
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirm(false)}>
                          {tr("Отмена")}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
