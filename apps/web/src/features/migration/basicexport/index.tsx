import { currentLanguage, localPlurals, tr } from "@polka/ui/locale";
import { useState, type RefObject } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Check, LoaderCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  ShadcnButton as Button,
} from "@polka/ui/shadcn";
import {
  exportFilename,
  exportWarning,
  type ExportTarget,
  type ExportRun,
  type Language,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import { useCommand } from "../../../app/use-command.js";
import "./export.css";
const pluralRules = localPlurals;
const fileLanguage = (language: Language) =>
  language === "ru" ? tr("Русский") : language === "en" ? tr("Английский") : tr("Китайский (упрощённый)");
function unit(n: number, page: boolean) {
  const rule = pluralRules.select(n);
  return page
    ? rule === "one"
      ? tr("документ")
      : rule === "few"
        ? tr("документа")
        : tr("документов")
    : rule === "one"
      ? tr("объект")
      : rule === "few"
        ? tr("объекта")
        : tr("объектов");
}
const names = {
  get queued() {
    return tr("В очереди");
  },
  get running() {
    return tr("Подготовка");
  },
  get ready() {
    return tr("Готово");
  },
  get failed() {
    return tr("Не удалось подготовить");
  },
  get cancelled() {
    return tr("Отменено");
  },
  get expired() {
    return tr("Срок хранения истёк");
  },
};
const errors = {
  get access_changed() {
    return tr("Права или источник изменились. Создайте новую выгрузку.");
  },
  get limit_exceeded() {
    return tr("Слишком большая выгрузка: не более 100 000 задач, 10 000 записей и 256 МБ.");
  },
  get processing_failed() {
    return tr("Не удалось подготовить файл. Создайте новую выгрузку.");
  },
};
export function ExportPanel({
  kind,
  id,
  title,
  me,
  container,
  open,
  onOpenChange,
  saved = true,
}: {
  kind: ExportTarget["kind"];
  id: string;
  title: string;
  me: string;
  container: RefObject<HTMLDivElement | null>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  saved?: boolean;
}) {
  const [format, setFormat] = useState<"csv" | "json" | "markdown">(kind === "page" ? "markdown" : "csv");
  const [language, setLanguage] = useState<Language>();
  const [error, setError] = useState(""),
    [downloading, setDownloading] = useState<string | null>(null);
  const cache = useQueryClient();
  const target: ExportTarget =
    kind === "page"
      ? { kind, id, format: "markdown" }
      : { kind, id, format: format === "markdown" ? "csv" : format };
  const key = ["exports", me, kind, id, format];
  const history = useQuery({
    queryKey: key,
    queryFn: () => client.exports(target),
    enabled: open,
    refetchInterval: (q) =>
      open && q.state.data?.some((r) => ["queued", "running"].includes(r.state)) ? 2000 : false,
    gcTime: 0,
    retry: false,
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["exports", me, kind, id] });
  };
  const create = useCommand(
    client.createExport.bind(client),
    () => {
      setError("");
      refresh();
    },
    refresh,
  );
  const cancel = useCommand(
    (input: { id: string; commandId: string; expectedVersion: number }) =>
      client.cancelExport(input.id, { commandId: input.commandId, expectedVersion: input.expectedVersion }),
    () => {
      setError("");
      refresh();
    },
    refresh,
  );
  async function download(row: ExportRun) {
    setDownloading(row.id);
    setError("");
    try {
      const blob = await client.downloadExport(row.id),
        url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = exportFilename(row);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      setError(explain(e, tr("Не удалось скачать файл. Повторите попытку.")));
      refresh();
    } finally {
      setDownloading(null);
    }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={container.current} className="export-dialog">
        <DialogHeader>
          <DialogTitle>
            {kind === "page"
              ? tr("Экспорт документа")
              : kind === "database"
                ? tr("Экспорт реестра")
                : tr("Экспорт задач")}
          </DialogTitle>
          <DialogDescription>{title}</DialogDescription>
        </DialogHeader>
        <div className="export-options">
          <label>
            {tr("Формат")}
            <select
              aria-label={tr("Формат выгрузки")}
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
              disabled={create.frozen}
            >
              {kind === "page" ? (
                <option value="markdown">Markdown (.md)</option>
              ) : (
                <>
                  <option value="csv">{tr("Таблица CSV")}</option>
                  <option value="json">{tr("JSON с ID и структурой")}</option>
                </>
              )}
            </select>
          </label>
          <label>
            {tr("Язык файла")}
            <select
              value={language ?? currentLanguage()}
              onChange={(event) => setLanguage(event.target.value as Language)}
              disabled={create.frozen}
            >
              {(["en", "ru", "zh-CN"] as const).map((value) => (
                <option key={value} value={value}>
                  {fileLanguage(value)}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={!saved || create.isPending}
            onClick={() =>
              create.submit({
                commandId: crypto.randomUUID(),
                payload: target,
                language: language ?? currentLanguage(),
              })
            }
          >
            {create.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
            {create.isError && create.frozen ? tr("Повторить подготовку") : tr("Подготовить файл")}
          </Button>
        </div>
        <p className="export-note">
          {kind === "project"
            ? tr("Все активные доски и подзадачи проекта. Фильтры текущего экрана не ограничивают выгрузку.")
            : kind === "database"
              ? tr(
                  "Активные записи и поля исходного реестра. Фильтры представления не ограничивают выгрузку.",
                )
              : tr(
                  "Сохранённый текст и структура. Вложения и встроенные ресурсы обозначены без файлов.",
                )}{" "}
          {tr("Язык файла меняет только служебные подписи.")}{" "}
          {tr("Файл доступен только вам в течение суток.")}
        </p>
        {!saved && (
          <p role="status" className="export-note">
            {tr("Дождитесь сохранения документа перед экспортом.")}
          </p>
        )}
        {(error || create.error || cancel.error) && (
          <p role="alert" className="shell-error">
            {error ||
              explain(create.error ?? cancel.error, tr("Не удалось выполнить действие. Повторите попытку."))}
          </p>
        )}
        {history.isLoading && <p role="status">{tr("Загрузка выгрузок…")}</p>}
        {history.isError && (
          <p role="alert">
            {tr("Не удалось получить выгрузки.")}{" "}
            <Button variant="ghost" onClick={() => void history.refetch()}>
              {tr("Повторить")}
            </Button>
          </p>
        )}
        {history.data?.length === 0 && (
          <p className="export-note">
            {tr("Готовых файлов пока нет. Подготовка продолжится, если закрыть это окно.")}
          </p>
        )}
        <ul className="export-history">
          {!history.isError &&
            history.data?.map((row) => (
              <li key={row.id}>
                <div>
                  <strong>
                    {row.state === "ready" && <Check size={15} />} {names[row.state]}
                  </strong>
                  <span>
                    {fileLanguage(row.language)} · {new Date(row.createdAt).toLocaleString(currentLanguage())}{" "}
                    · {row.processed} {unit(row.processed, kind === "page")}
                    {row.bytes > 0 ? tr(" · {0} КБ", Math.max(1, Math.ceil(row.bytes / 1024))) : ""}
                  </span>
                  {row.error && <p role="status">{errors[row.error]}</p>}
                  {row.warnings.length > 0 && (
                    <details className="export-details">
                      <summary>{tr("Состав и ограничения")}</summary>
                      {row.warnings.map((w) => (
                        <p className="export-note" key={w}>
                          {exportWarning(w, currentLanguage())}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
                <div className="export-row-actions">
                  {row.state === "ready" && (
                    <Button
                      variant="outline"
                      disabled={downloading !== null}
                      onClick={() => void download(row)}
                    >
                      <Download size={15} />
                      {downloading === row.id ? tr("Скачивание…") : tr("Скачать")}
                    </Button>
                  )}
                  {["queued", "running", "ready"].includes(row.state) && (
                    <Button
                      variant="ghost"
                      disabled={cancel.isPending || (cancel.frozen && cancel.variables?.id !== row.id)}
                      onClick={() =>
                        cancel.submit({
                          id: row.id,
                          commandId: crypto.randomUUID(),
                          expectedVersion: row.version,
                        })
                      }
                    >
                      {tr("Отменить")}
                    </Button>
                  )}
                </div>
              </li>
            ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
export function ExportButton(props: {
  kind: ExportTarget["kind"];
  id: string;
  title: string;
  me: string;
  container: RefObject<HTMLDivElement | null>;
  saved?: boolean;
  showLabel?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="ghost"
        size={props.showLabel ? "sm" : "icon"}
        aria-label={props.kind === "page" ? tr("Экспорт документа") : tr("Экспорт реестра")}
        onClick={() => setOpen(true)}
      >
        <Download size={17} />
        {props.showLabel && (props.kind === "page" ? tr("Экспорт документа") : tr("Экспорт реестра"))}
      </Button>
      <ExportPanel key={props.me + props.id} {...props} open={open} onOpenChange={setOpen} />
    </>
  );
}
