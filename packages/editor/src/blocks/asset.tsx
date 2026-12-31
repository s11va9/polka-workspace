import { tr } from "@polka/ui/locale";
import { createContext, useContext, useEffect, useState } from "react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
export type DocumentMedia = {
  metadata(id: string): Promise<{ filename: string; contentType: string; version: number; state: string }>;
  bytes(id: string): Promise<Blob>;
};
export const MediaContext = createContext<DocumentMedia | undefined>(undefined);
export function AssetBlock({ node }: NodeViewProps) {
  const media = useContext(MediaContext),
    id = String(node.attrs.fileId),
    kind = node.attrs.kind;
  const [data, setData] = useState<{ filename: string; url?: string }>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true,
      url: string | undefined,
      version: number | undefined,
      running = false;
    const refresh = async () => {
      if (!media || running) return;
      running = true;
      try {
        const item = await media.metadata(id);
        if (item.state !== "available") throw new Error("unavailable");
        if (version !== item.version) {
          let next: string | undefined;
          if (kind === "image" && ["image/png", "image/jpeg"].includes(item.contentType)) {
            const bytes = await media.bytes(id);
            if (!alive) return;
            next = URL.createObjectURL(new Blob([bytes], { type: item.contentType }));
          }
          if (url) URL.revokeObjectURL(url);
          url = next;
          version = item.version;
        }
        if (alive) {
          setError("");
          setData({ filename: item.filename, ...(url ? { url } : {}) });
        }
      } catch {
        if (url) URL.revokeObjectURL(url);
        url = undefined;
        version = undefined;
        if (alive) {
          setData(undefined);
          setError(tr("Вложение недоступно"));
        }
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 15000);
    return () => {
      alive = false;
      clearInterval(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [media, id, kind]);
  return (
    <NodeViewWrapper className="document-asset" contentEditable={false}>
      {error ? (
        <span>{error}</span>
      ) : !data ? (
        <span>{tr("Открываем вложение…")}</span>
      ) : (
        <>
          {data.url && <img src={data.url} alt={data.filename} loading="lazy" />}
          <span>{data.filename}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              if (!media) return;
              setBusy(true);
              try {
                const blob = await media.bytes(id),
                  url = URL.createObjectURL(blob),
                  a = document.createElement("a");
                a.href = url;
                a.download = data.filename;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
              } catch {
                setError(tr("Не удалось скачать вложение"));
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr("Скачать")}
          </Button>
        </>
      )}
    </NodeViewWrapper>
  );
}
