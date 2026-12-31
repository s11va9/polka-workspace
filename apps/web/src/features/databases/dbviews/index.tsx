import { tr } from "@polka/ui/locale";
import { useChoiceSearch } from "../../tasks/task-choices.js";
import type { OpenDocument } from "../../../app/workspace-location.js";
import { useState, useEffect } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, List, Table2, Plus, SlidersHorizontal, ArrowUpRight, X } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import {
  DatabaseQuerySchema,
  DatabaseViewCreateSchema,
  DatabaseViewCommandSchema,
  DatabaseViewResultSchema,
  type Database,
  type DatabaseQuery,
  type DatabaseProperty,
  type DatabaseView,
  type PageCard,
} from "@polka/contracts";
import { client, explain } from "../../../api.js";
import {
  DatabaseTable,
  useCommand,
  OperationError,
  ValueInput,
  useRegistryPeople,
  type Container,
  type RecordDataSource,
} from "../database/index.js";
const empty = (): DatabaseQuery => ({ title: "", conditions: [], sort: [] });
const layouts = {
  table: {
    get name() {
      return tr("Таблица");
    },
    icon: Table2,
  },
  list: {
    get name() {
      return tr("Список");
    },
    icon: List,
  },
  gallery: {
    get name() {
      return tr("Галерея");
    },
    icon: LayoutGrid,
  },
} as const;
const operators = {
  get eq() {
    return tr("Равно");
  },
  get contains() {
    return tr("Содержит");
  },
  get gt() {
    return tr("Больше");
  },
  get gte() {
    return tr("Не меньше");
  },
  get lt() {
    return tr("Меньше");
  },
  get lte() {
    return tr("Не больше");
  },
  get empty() {
    return tr("Пусто");
  },
  get not_empty() {
    return tr("Заполнено");
  },
} as const;
const allowed = (p: DatabaseProperty): DatabaseQuery["conditions"][number]["operator"][] => [
  "eq",
  ...(["text", "url", "multiselect"].includes(p.type) ? ["contains" as const] : []),
  ...(["number", "date"].includes(p.type) ? (["gt", "gte", "lt", "lte"] as const) : []),
  "empty",
  "not_empty",
];
export function PageDatabaseViews({
  page,
  selected,
  setSelected,
  me,
  container,
  credentialVersion,
  onSelect,
}: {
  page: PageCard;
  selected: string | undefined;
  setSelected: (id: string, replace?: boolean) => void;
  me: string;
  container: Container;
  credentialVersion: number;
  onSelect: OpenDocument;
}) {
  const cache = useQueryClient(),
    [creating, setCreating] = useState(false),
    [title, setTitle] = useState(""),
    [databaseId, setDatabaseId] = useState(""),
    [layout, setLayout] = useState<DatabaseView["layout"]>("table"),
    [error, setError] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["database-views", page.id, me],
    queryFn: () => client.databaseViews(page.id),
    refetchInterval: 15000,
  });
  const search = useChoiceSearch();
  const sources = useInfiniteQuery({
    queryKey: ["databases", "sources", me, page.id, search.term],
    queryFn: ({ pageParam }) => client.databaseSources(page.id, search.term, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    enabled: creating && !search.settling,
    refetchInterval: 15000,
  });
  const choices = sources.data?.pages.flatMap((part) => part.items) ?? [];
  const refresh = () => {
    for (const key of [
      "database-views",
      "database-view",
      "database-records",
      "databases",
      "page",
      "page-children",
    ])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const op = useCommand(
    client.createDatabaseView.bind(client),
    (result) => {
      setSelected(DatabaseViewResultSchema.parse(result).id);
      setCreating(false);
      setTitle("");
      setDatabaseId("");
      search.setInput("");
      refresh();
    },
    refresh,
  );
  const current = selected ? q.data?.find((row) => row.id === selected) : q.data?.find((v) => !v.archived);
  useEffect(() => {
    if (!selected && current) setSelected(current.id, true);
  }, [selected, current, setSelected]);
  return (
    <section className="database-workspace database-views" aria-label={tr("Представления реестров")}>
      <header className="database-toolbar">
        <h3>
          <LayoutGrid size={18} />
          {tr("Представления")}
        </h3>
        {!!q.data?.length && (
          <select
            aria-label={tr("Выбрать представление")}
            value={current?.id ?? ""}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="" disabled>
              {tr("Выбрать представление")}
            </option>
            {q.data.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
                {v.archived ? tr(" · архив") : ""}
              </option>
            ))}
          </select>
        )}
        {page.canMove && (
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus size={14} />
            {tr("Добавить представление")}
          </Button>
        )}
      </header>
      {q.isPending && <p role="status">{tr("Загружаем представления…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Представления недоступны.")}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {q.isSuccess && !q.data.length && !selected && (
        <p className="database-empty">{tr("На странице пока нет представлений.")}</p>
      )}
      {q.isSuccess && selected && !current && <p role="status">{tr("Представление недоступно.")}</p>}
      {current && !q.isError && (
        <View
          key={current.id + ":" + current.version}
          id={current.id}
          page={page}
          me={me}
          container={container}
          credentialVersion={credentialVersion}
          onSelect={onSelect}
          refresh={refresh}
        />
      )}
      <Dialog
        open={creating}
        onOpenChange={(v) => {
          if (!op.isPending) setCreating(v);
        }}
      >
        <DialogContent container={container.current} className="database-schema-dialog">
          <DialogHeader>
            <DialogTitle>{tr("Новое представление")}</DialogTitle>
            <DialogDescription>
              {tr("Представление показывает записи выбранного реестра с его правами доступа.")}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = DatabaseViewCreateSchema.safeParse({
                commandId: crypto.randomUUID(),
                payload: { databaseId, hostPageId: page.id, title, layout, query: empty() },
              });
              if (!parsed.success) {
                setError(tr("Введите название и выберите исходный реестр."));
                return;
              }
              setError(null);
              op.submit(parsed.data);
            }}
          >
            <label>
              {tr("Название представления")}
              <Input
                required
                autoFocus
                maxLength={200}
                value={title}
                disabled={op.frozen}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <fieldset className="registry-source-picker" disabled={op.frozen}>
              <legend>{tr("Исходный реестр")}</legend>
              <Input
                aria-label={tr("Поиск реестра")}
                placeholder={tr("Название реестра или страницы")}
                maxLength={200}
                value={search.input}
                onChange={(e) => {
                  search.setInput(e.target.value);
                  setDatabaseId("");
                }}
              />
              {search.settling || sources.isPending ? (
                <p role="status">{tr("Ищем реестры…")}</p>
              ) : sources.isError ? (
                <p role="alert">
                  {tr("Не удалось загрузить реестры.")}{" "}
                  <Button type="button" variant="ghost" onClick={() => void sources.refetch()}>
                    {tr("Повторить")}
                  </Button>
                </p>
              ) : (
                <div className="registry-source-results">
                  {choices.map((source) => (
                    <label className="registry-source-option" key={source.id}>
                      <input
                        type="radio"
                        name="registry-source"
                        checked={databaseId === source.id}
                        onChange={() => setDatabaseId(source.id)}
                      />
                      <span>
                        {source.title}
                        <small>
                          {source.scopeName} · {source.pageTitle}
                        </small>
                      </span>
                    </label>
                  ))}
                  {!choices.length && (
                    <p role="status">
                      {search.term ? tr("Реестры не найдены.") : tr("Нет доступных реестров.")}
                    </p>
                  )}
                  {sources.hasNextPage && (
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={sources.isFetchingNextPage}
                      onClick={() => void sources.fetchNextPage()}
                    >
                      {tr("Ещё реестры")}
                    </Button>
                  )}
                </div>
              )}
            </fieldset>
            <label>
              {tr("Вид")}
              <select
                aria-label={tr("Вид представления")}
                value={layout}
                disabled={op.frozen}
                onChange={(e) => setLayout(e.target.value as DatabaseView["layout"])}
              >
                {Object.entries(layouts).map(([id, v]) => (
                  <option key={id} value={id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            {error && <p role="alert">{error}</p>}
            <OperationError error={op.error} />
            <Button type="submit" disabled={op.isPending}>
              {op.frozen ? tr("Повторить создание") : tr("Создать представление")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
function View({
  id,
  page,
  me,
  container,
  credentialVersion,
  onSelect,
  refresh,
}: {
  id: string;
  page: PageCard;
  me: string;
  container: Container;
  credentialVersion: number;
  onSelect: OpenDocument;
  refresh: () => void;
}) {
  const q = useQuery({
    queryKey: ["database-view", id, me],
    queryFn: () => client.databaseView(id),
    refetchInterval: 15000,
  });
  if (q.isPending) return <p role="status">{tr("Открываем источник…")}</p>;
  if (q.isError)
    return (
      <p role="alert">
        {explain(q.error, tr("Источник недоступен"))}{" "}
        <Button variant="ghost" onClick={() => void q.refetch()}>
          {tr("Повторить")}
        </Button>
      </p>
    );
  return (
    <ViewContent
      key={q.data.view.version}
      view={q.data.view}
      db={q.data.source}
      page={page}
      me={me}
      container={container}
      credentialVersion={credentialVersion}
      onSelect={onSelect}
      refresh={refresh}
    />
  );
}
function ViewContent({
  view,
  db,
  page,
  me,
  container,
  credentialVersion,
  onSelect,
  refresh,
}: {
  view: DatabaseView;
  db: Database;
  page: PageCard;
  me: string;
  container: Container;
  credentialVersion: number;
  onSelect: OpenDocument;
  refresh: () => void;
}) {
  const [layout, setLayout] = useState(view.layout),
    [query, setQuery] = useState(view.query),
    [filters, setFilters] = useState(false),
    [manage, setManage] = useState(false);
  const sourcePage = useQuery({
    queryKey: ["page", db.sourcePageId, me],
    queryFn: () => client.page(db.sourcePageId),
    refetchInterval: 15000,
  });
  const people = useRegistryPeople(sourcePage.data, me, filters);
  const source: RecordDataSource = {
    key: ["view", view.id, view.version, query],
    layout,
    load: async (cursor, archived) => {
      const result = await client.queryDatabaseView(view.id, {
        expectedViewVersion: view.version,
        archived,
        query,
        cursor: typeof cursor === "object" ? cursor : null,
      });
      return { ...result.page, nextCursor: result.nextCursor, database: result.source };
    },
    create: (input) => client.createViewRecord(view.id, input),
    change: (rid, input) => client.changeViewRecord(view.id, rid, input),
  };
  return (
    <>
      <div className="database-toolbar">
        <div className="database-actions" role="group" aria-label={tr("Вид записей")}>
          {Object.entries(layouts).map(([id, v]) => (
            <Button
              key={id}
              variant={layout === id ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={layout === id}
              onClick={() => setLayout(id as DatabaseView["layout"])}
            >
              <v.icon size={15} />
              {v.name}
            </Button>
          ))}
        </div>
        <div className="database-actions">
          <Button variant="outline" size="sm" onClick={() => setFilters(true)}>
            <SlidersHorizontal size={14} />
            {tr("Фильтры")}
            {query.conditions.length + (query.title ? 1 : 0)
              ? ` · ${query.conditions.length + (query.title ? 1 : 0)}`
              : ""}
          </Button>
          {view.canManage && (
            <Button variant="ghost" size="sm" onClick={() => setManage(true)}>
              {tr("Настройки представления")}
            </Button>
          )}
        </div>
      </div>
      <div className="database-view-source">
        <span>
          {tr("Источник:")} {db.title}
          {db.sourcePageId !== page.id ? tr(" · связанное представление") : ""}
        </span>
        <Button
          variant="ghost"
          size="sm"
          disabled={!sourcePage.isSuccess}
          onClick={() =>
            onSelect(db.sourcePageId, { data: "tables", item: db.id }, false, sourcePage.data?.projectId)
          }
        >
          <ArrowUpRight size={13} />
          {tr("Открыть источник")}
        </Button>
      </div>
      {view.archived ? (
        <p className="database-empty">{tr("Представление в архиве. Записи в источнике сохранены.")}</p>
      ) : sourcePage.isPending ? (
        <p role="status">{tr("Проверяем страницу источника…")}</p>
      ) : sourcePage.isError ? (
        <p role="alert">{tr("Источник недоступен.")}</p>
      ) : (
        <DatabaseTable
          db={db}
          source={source}
          page={sourcePage.data}
          me={me}
          container={container}
          credentialVersion={credentialVersion}
          onSelect={onSelect}
          refresh={refresh}
        />
      )}
      <QueryDialog
        key={filters ? "open" : "closed"}
        open={filters}
        people={people}
        query={query}
        db={db}
        container={container}
        onClose={() => setFilters(false)}
        onApply={(q) => {
          setQuery(q);
          setFilters(false);
        }}
      />
      <SettingsDialog
        open={manage}
        view={view}
        layout={layout}
        query={query}
        container={container}
        onClose={() => setManage(false)}
        refresh={refresh}
      />
    </>
  );
}
function QueryDialog({
  open,
  people,
  query,
  db,
  container,
  onClose,
  onApply,
}: {
  open: boolean;
  people: ReturnType<typeof useRegistryPeople>;
  query: DatabaseQuery;
  db: Database;
  container: Container;
  onClose: () => void;
  onApply: (q: DatabaseQuery) => void;
}) {
  const [draft, setDraft] = useState(query),
    fields = db.properties.filter((p) => !p.archived);
  const condition = (i: number, patch: Partial<DatabaseQuery["conditions"][number]>) =>
    setDraft((q) => ({ ...q, conditions: q.conditions.map((v, n) => (n === i ? { ...v, ...patch } : v)) }));
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent container={container.current} className="database-schema-dialog">
        <DialogHeader>
          <DialogTitle>{tr("Фильтры представления")}</DialogTitle>
          <DialogDescription>
            {tr("В этом представлении останутся записи, подходящие под все условия.")}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApply(DatabaseQuerySchema.parse(draft));
          }}
        >
          <label>
            {tr("Поиск по названию")}
            <Input
              aria-label={tr("Поиск по названию")}
              maxLength={100}
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          {draft.conditions.map((c, i) => {
            const f = fields.find((p) => p.id === c.propertyId);
            return (
              <fieldset key={i} className="database-query-condition">
                <legend>
                  {tr("Условие")} {i + 1}
                </legend>
                <select
                  aria-label={tr("Поле условия {0}", i + 1)}
                  value={c.propertyId}
                  onChange={(e) => condition(i, { propertyId: e.target.value, operator: "eq", value: null })}
                >
                  {!f && <option value={c.propertyId}>{tr("Поле скрыто — замените условие")}</option>}
                  {fields.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {f && (
                  <>
                    <select
                      aria-label={tr("Оператор условия {0}", i + 1)}
                      value={c.operator}
                      onChange={(e) =>
                        condition(i, { operator: e.target.value as typeof c.operator, value: null })
                      }
                    >
                      {allowed(f).map((id) => (
                        <option key={id} value={id}>
                          {operators[id]}
                        </option>
                      ))}
                    </select>
                    {!["empty", "not_empty"].includes(c.operator) && (
                      <ValueInput
                        field={
                          f.type === "multiselect" && c.operator === "contains" ? { ...f, type: "select" } : f
                        }
                        value={c.value}
                        onChange={(value) => condition(i, { value })}
                        people={people.options}
                        disabled={f.type === "person" && (people.loading || people.failed)}
                      />
                    )}
                    {f.type === "person" && !["empty", "not_empty"].includes(c.operator) && people.failed && (
                      <p role="alert">
                        {tr("Не удалось загрузить участников.")}{" "}
                        <Button variant="ghost" type="button" onClick={people.retry}>
                          {tr("Повторить")}
                        </Button>
                      </p>
                    )}
                  </>
                )}
                <Button
                  variant="ghost"
                  type="button"
                  size="icon-sm"
                  aria-label={tr("Удалить условие {0}", i + 1)}
                  onClick={() =>
                    setDraft({ ...draft, conditions: draft.conditions.filter((_, n) => n !== i) })
                  }
                >
                  <X size={14} />
                </Button>
              </fieldset>
            );
          })}
          <Button
            type="button"
            variant="outline"
            disabled={!fields.length || draft.conditions.length >= 10}
            onClick={() =>
              setDraft({
                ...draft,
                conditions: [
                  ...draft.conditions,
                  { propertyId: fields[0]!.id, operator: "not_empty", value: null },
                ],
              })
            }
          >
            {tr("Добавить условие")}
          </Button>
          {draft.sort.map((s, i) => (
            <div key={i} className="database-query-sort">
              <select
                aria-label={tr("Поле сортировки {0}", i + 1)}
                value={s.propertyId ?? "title"}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sort: draft.sort.map((v, n) =>
                      n === i ? { ...v, propertyId: e.target.value === "title" ? null : e.target.value } : v,
                    ),
                  })
                }
              >
                <option value="title">{tr("Название")}</option>
                {s.propertyId && !fields.some((f) => f.id === s.propertyId) && (
                  <option value={s.propertyId}>{tr("Скрытое поле")}</option>
                )}
                {fields
                  .filter((f) => !["person", "multiselect"].includes(f.type))
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <select
                aria-label={tr("Направление сортировки {0}", i + 1)}
                value={s.direction}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    sort: draft.sort.map((v, n) =>
                      n === i ? { ...v, direction: e.target.value as "asc" | "desc" } : v,
                    ),
                  })
                }
              >
                <option value="asc">{tr("По возрастанию")}</option>
                <option value="desc">{tr("По убыванию")}</option>
              </select>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={tr("Удалить сортировку {0}", i + 1)}
                onClick={() => setDraft({ ...draft, sort: draft.sort.filter((_, n) => n !== i) })}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            disabled={draft.sort.length >= 3}
            onClick={() =>
              setDraft({ ...draft, sort: [...draft.sort, { propertyId: null, direction: "asc" }] })
            }
          >
            {tr("Добавить сортировку")}
          </Button>
          <div className="database-actions">
            <Button type="submit">{tr("Применить фильтры")}</Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(empty())}>
              {tr("Сбросить")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function SettingsDialog({
  open,
  view,
  layout,
  query,
  container,
  onClose,
  refresh,
}: {
  open: boolean;
  view: DatabaseView;
  layout: DatabaseView["layout"];
  query: DatabaseQuery;
  container: Container;
  onClose: () => void;
  refresh: () => void;
}) {
  const [title, setTitle] = useState(view.title),
    [archived, setArchived] = useState(view.archived);
  const op = useCommand(
    (input: Parameters<typeof client.changeDatabaseView>[1]) => client.changeDatabaseView(view.id, input),
    () => {
      refresh();
      onClose();
    },
    refresh,
  );
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !op.isPending) onClose();
      }}
    >
      <DialogContent container={container.current} className="database-schema-dialog">
        <DialogHeader>
          <DialogTitle>{tr("Настройки представления")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Сохраняются текущие вид, фильтры и сортировка. Источник и другие представления не меняются.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            op.submit(
              DatabaseViewCommandSchema.parse({
                commandId: crypto.randomUUID(),
                expectedVersion: view.version,
                payload: { title, layout, query, archived },
              }),
            );
          }}
        >
          <label>
            {tr("Название представления")}
            <Input
              required
              maxLength={200}
              value={title}
              disabled={op.frozen}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <p className="database-muted">
            {layouts[layout].name} {tr("· Условия (")}
            {query.conditions.length}
            {tr(") · Сортировка (")}
            {query.sort.length})
          </p>
          <label className="database-checkbox">
            <input
              type="checkbox"
              checked={archived}
              disabled={op.frozen}
              onChange={(e) => setArchived(e.target.checked)}
            />
            {tr("В архив")}
          </label>
          <OperationError error={op.error} />
          <Button type="submit" disabled={op.isPending || !title.trim()}>
            {op.frozen ? tr("Повторить сохранение") : tr("Сохранить представление")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
