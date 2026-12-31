import { tr } from "@polka/ui/locale";
import { useEffect, useId, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, FileText, CheckCheck, BriefcaseBusiness, ArrowDown, ArrowUp } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  ShadcnInput as Input,
  ShadcnButton as Button,
} from "@polka/ui/shadcn";
import type { SearchItem, SearchQuery } from "@polka/contracts";
import { client } from "../../../api.js";
import "./search.css";
const labels = {
  get task() {
    return tr("Задача");
  },
  get page() {
    return tr("Документ");
  },
  get project() {
    return tr("Проект");
  },
};
const icons = { task: CheckCheck, page: FileText, project: BriefcaseBusiness };
export function SearchPalette({
  open,
  onOpenChange,
  container,
  finalFocus,
  onSelect,
  actorKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  container: RefObject<HTMLDivElement | null>;
  finalFocus: RefObject<HTMLElement | null>;
  onSelect: (item: SearchItem) => void;
  actorKey: string;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [kind, setKind] = useState<SearchQuery["kind"]>();
  const [offset, setOffset] = useState(0);
  const [active, setActive] = useState(0);
  const listId = useId();
  useEffect(() => {
    if (open) {
      setQuery("");
      setDebounced("");
      setKind(undefined);
      setOffset(0);
      setActive(0);
    }
  }, [open]);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(query.trim());
      setOffset(0);
      setActive(0);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);
  const valid = query.trim().length >= 2;
  const settled = query.trim() === debounced;
  const result = useQuery({
    queryKey: ["search", actorKey, debounced, kind, offset],
    queryFn: () => client.search({ q: debounced, ...(kind ? { kind } : {}), limit: 20, offset }),
    enabled: open && debounced.length >= 2,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const items = valid && settled && result.isSuccess && !result.isFetching ? result.data.items : [];
  const choose = (item: SearchItem) => {
    onSelect(item);
    onOpenChange(false);
  };
  useEffect(() => {
    document.getElementById(listId + "-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        container={container}
        finalFocus={finalFocus}
        className="shell-command polka-search"
        closeLabel={tr("Закрыть поиск")}
      >
        <DialogHeader>
          <DialogTitle>{tr("Поиск по полке")}</DialogTitle>
          <DialogDescription>
            {tr("Задачи, документы и проекты, к которым у вас есть доступ")}
          </DialogDescription>
        </DialogHeader>
        <div className="polka-search-input">
          <Search size={18} aria-hidden />
          <Input
            autoFocus
            maxLength={160}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={items[active] ? listId + "-" + active : undefined}
            aria-label={tr("Поиск по полке")}
            placeholder={tr("Название, текст или № задачи…")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (!items.length) return;
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
              }
              if (e.key === "Enter" && items[active]) {
                e.preventDefault();
                choose(items[active]!);
              }
            }}
          />
        </div>
        <div className="polka-search-types" aria-label={tr("Тип результата")}>
          {(
            [
              [undefined, tr("Всё")],
              ["task", tr("Задачи")],
              ["page", tr("Документы")],
              ["project", tr("Проекты")],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={label}
              variant={kind === value ? "secondary" : "ghost"}
              aria-pressed={kind === value}
              onClick={() => {
                setKind(value);
                setOffset(0);
                setActive(0);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        <div
          className="polka-search-results"
          role="listbox"
          id={listId}
          aria-label={tr("Результаты поиска")}
          aria-busy={valid && (!settled || result.isFetching)}
        >
          {items.map((item, index) => {
            const Icon = icons[item.kind];
            return (
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                id={listId + "-" + index}
                key={item.kind + item.id}
                className="polka-search-result"
                onMouseMove={() => setActive(index)}
                onClick={() => choose(item)}
              >
                <span className="polka-search-icon">
                  <Icon size={18} aria-hidden />
                </span>
                <span className="polka-search-copy">
                  <strong>{item.title}</strong>
                  <small>
                    {labels[item.kind]}
                    {item.key ? " · " + item.key : ""}
                    {item.projectName && item.kind !== "project"
                      ? " · " + item.projectName
                      : item.kind === "page" && !item.projectId
                        ? tr(" · Личная страница")
                        : ""}
                  </small>
                  {item.snippet && <span className="polka-search-snippet">{item.snippet}</span>}
                </span>
              </button>
            );
          })}
        </div>
        <div className="polka-search-status" role="status" aria-live="polite">
          {!valid ? (
            <p>{tr("Введите хотя бы два символа")}</p>
          ) : !settled || result.isFetching ? (
            <p>{tr("Ищем…")}</p>
          ) : result.isError ? (
            <div>
              <p>{tr("Не удалось выполнить поиск.")}</p>
              <Button variant="outline" onClick={() => void result.refetch()}>
                {tr("Повторить")}
              </Button>
            </div>
          ) : result.isSuccess && !items.length ? (
            <p>{tr("Ничего не найдено. Попробуйте другое название или слово из текста.")}</p>
          ) : result.isSuccess ? (
            <p>
              {tr("Найдено:")} {result.data.total}
            </p>
          ) : null}
        </div>
        <footer className="polka-search-footer">
          <span>
            <ArrowUp size={12} />
            <ArrowDown size={12} /> {tr("выбрать · Enter открыть")}
          </span>
          <div>
            {offset > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  setOffset(Math.max(0, offset - 20));
                  setActive(0);
                }}
              >
                {tr("Назад")}
              </Button>
            )}
            {result.isSuccess && !result.isFetching && settled && result.data.nextOffset !== null && (
              <Button
                variant="ghost"
                onClick={() => {
                  setOffset(result.data.nextOffset!);
                  setActive(0);
                }}
              >
                {tr("Далее")}
              </Button>
            )}
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
