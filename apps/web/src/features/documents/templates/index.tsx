import { currentLanguage, tr } from "@polka/ui/locale";
import { useEffect, useRef, useState } from "react";
import { LayoutTemplate } from "lucide-react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  SaveTemplateSchema,
  type SaveTemplate,
  type PageCard,
  type TemplateReference,
} from "@polka/contracts";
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
export function templateReference(value: string): TemplateReference | null {
  if (!value) return null;
  if (value.startsWith("builtin:"))
    return {
      kind: "builtin",
      key: value.slice(8) as Extract<TemplateReference, { kind: "builtin" }>["key"],
      initialLanguage: currentLanguage(),
    };
  return { kind: "saved", id: value.slice(6) };
}
export function templateValue(ref: TemplateReference | null) {
  return !ref ? "" : ref.kind === "builtin" ? "builtin:" + ref.key : "saved:" + ref.id;
}
export function TemplatePicker({
  me,
  projectId,
  value,
  onChange,
  disabled,
}: {
  me: string;
  projectId: string | null;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const q = useInfiniteQuery({
    queryKey: ["page-templates", me, projectId],
    queryFn: ({ pageParam }) =>
      client.pageTemplates({
        ...(projectId ? { projectId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return (
    <div className="page-template-picker">
      <label>
        {tr("Начать с шаблона")}
        <select
          aria-label={tr("Шаблон страницы")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || q.isPending || q.isError}
        >
          <option value="">{tr("Пустая страница")}</option>
          {q.data?.pages[0]?.builtins.map((t) => (
            <option key={t.key} value={"builtin:" + t.key}>
              {tr(t.name)}
            </option>
          ))}
          {q.data?.pages
            .flatMap((p) => p.templates)
            .map((t) => (
              <option key={t.id} value={"saved:" + t.id} disabled={!t.canUse}>
                {t.name}
                {t.assetCount ? tr(" · вложений: {0}", t.assetCount) : ""}
              </option>
            ))}
        </select>
      </label>
      {q.isPending && <p role="status">{tr("Загружаем шаблоны…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Шаблоны недоступны.")}{" "}
          <Button variant="link" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {q.hasNextPage && (
        <Button
          variant="link"
          disabled={q.isFetchingNextPage || disabled}
          onClick={() => void q.fetchNextPage()}
        >
          {tr("Ещё шаблоны")}
        </Button>
      )}
    </div>
  );
}
function stored(key: string) {
  try {
    const p = SaveTemplateSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    return p.success ? p.data : null;
  } catch {
    return null;
  }
}
export function SavePageTemplate({
  page,
  me,
  saved,
  container,
}: {
  page: PageCard;
  me: string;
  saved: boolean;
  container: React.RefObject<HTMLDivElement | null>;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(""),
    [error, setError] = useState("");
  const key = `polka:save-template:${me}:${page.id}`;
  const [held, setHeld] = useState<SaveTemplate | null>(() => stored(key));
  const opener = useRef<HTMLButtonElement | null>(null),
    cache = useQueryClient();
  const remember = (intent: SaveTemplate | null) => {
    setHeld(intent);
    try {
      if (intent) sessionStorage.setItem(key, JSON.stringify(intent));
      else sessionStorage.removeItem(key);
    } catch {
      /* Mounted exact intent remains. */
    }
  };
  const m = useMutation({
    mutationFn: async () => {
      let intent = held;
      if (!intent) {
        const latest = await client.pageVersions(page.id);
        intent = {
          commandId: crypto.randomUUID(),
          expectedContentSeq: latest.contentSeq,
          payload: { name: name.trim() },
        };
        remember(intent);
      }
      return client.savePageTemplate(page.id, intent);
    },
    onSuccess: async () => {
      remember(null);
      setName("");
      setError("");
      await cache.invalidateQueries({ queryKey: ["page-templates", me] });
      setOpen(false);
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось подтвердить сохранение. Повторите тот же запрос.")));
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) remember(null);
    },
  });
  return (
    <>
      <Button variant="ghost" size="sm" ref={opener} onClick={() => setOpen(true)}>
        <LayoutTemplate size={15} /> {tr("Шаблон")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent container={container} finalFocus={opener} className="page-dialog">
          <DialogHeader>
            <DialogTitle>{tr("Сохранить шаблон")}</DialogTitle>
            <DialogDescription>
              {tr("Шаблон будет виден тем, у кого есть доступ к исходной странице.")}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setError("");
              m.mutate();
            }}
          >
            <label>
              {tr("Название")}
              <Input
                aria-label={tr("Название шаблона")}
                maxLength={120}
                value={held?.payload.name ?? name}
                disabled={!!held || m.isPending}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {!saved && <p className="page-muted">{tr("Дождитесь сохранения текста.")}</p>}
            {error && <p role="alert">{error}</p>}
            <Button type="submit" disabled={m.isPending || (!held && (!saved || !name.trim()))}>
              {m.isPending ? tr("Сохраняем…") : held ? tr("Повторить сохранение") : tr("Сохранить шаблон")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

const cloneErrors = {
  get access() {
    return tr("Доступ изменился. Копирование остановлено.");
  },
  get source_changed() {
    return tr("Вложение источника больше недоступно.");
  },
  get malware() {
    return tr("Файл не прошёл антивирусную проверку.");
  },
  get checksum() {
    return tr("Контрольная сумма копии не совпала.");
  },
  get content_type() {
    return tr("Тип файла не прошёл проверку.");
  },
  get size() {
    return tr("Размер файла не прошёл проверку.");
  },
  get expired() {
    return tr("Истёк срок операции (24 часа).");
  },
};
export function TemplateCloneProgress({
  id,
  me,
  onCreated,
  onCancelled,
  onRestart,
}: {
  id: string;
  me: string;
  onCreated: (id: string) => void;
  onCancelled: () => void;
  onRestart: () => void;
}) {
  const q = useQuery({
    queryKey: ["page-template-clone", me, id],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const state = await client.templateClone(id);
      return ["copying", "ready", "paused"].includes(state.state) ? client.continueTemplateClone(id) : state;
    },
    refetchInterval: (query) =>
      query.state.error ||
      (query.state.data && ["published", "failed", "cancelled"].includes(query.state.data.state))
        ? false
        : 2000,
  });
  const completed = useRef(false),
    cancelId = useRef<string | null>(null);
  useEffect(() => {
    if (q.data?.state === "published" && q.data.page && !completed.current) {
      completed.current = true;
      onCreated(q.data.page.id);
    }
  }, [q.data, onCreated]);
  const cancel = useMutation({
    mutationFn: () => client.cancelTemplateClone(id, (cancelId.current ??= crypto.randomUUID())),
    onSuccess: onCancelled,
  });
  const terminal = q.data && ["failed", "cancelled"].includes(q.data.state);
  return (
    <div className="template-clone-progress">
      <p role="status">
        {q.isError
          ? tr("Результат операции не подтверждён.")
          : q.data
            ? tr(
                "Вложения: {0} из {1}. {2}",
                q.data.completedAssets,
                q.data.totalAssets,
                q.data.state === "published"
                  ? tr("Страница создана.")
                  : terminal
                    ? tr("Копирование остановлено.")
                    : tr("Копируем и проверяем…"),
              )
            : tr("Проверяем состояние копирования…")}
      </p>
      <p>
        {tr(
          "Страница появится после проверки всех вложений. Можно закрыть окно и продолжить создание позже.",
        )}
      </p>
      {q.data?.error && <p role="alert">{cloneErrors[q.data.error]}</p>}
      {q.isError && (
        <p role="alert">{explain(q.error, tr("Копирование не подтверждено. Операция сохранена."))}</p>
      )}
      {cancel.isError && <p role="alert">{explain(cancel.error, tr("Не удалось подтвердить отмену."))}</p>}
      {q.isError && (
        <Button type="button" variant="outline" onClick={() => void q.refetch()}>
          {tr("Проверить снова")}
        </Button>
      )}
      {terminal && (
        <Button type="button" onClick={onRestart}>
          {tr("Начать заново")}
        </Button>
      )}
      {!terminal && q.data?.state !== "published" && (
        <Button type="button" variant="outline" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
          {tr("Отменить копирование")}
        </Button>
      )}
    </div>
  );
}
