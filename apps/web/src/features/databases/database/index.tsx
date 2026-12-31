import { formatDay, localPlurals, tr } from "@polka/ui/locale";
import { ExportButton } from "../../migration/basicexport/index.js";
import { RecordTasks } from "./record-tasks.js";
import { TaskDateField } from "../../tasks/task-date-field.js";
import "../../tasks/task-pickers.css";
export { useCommand } from "../../../app/use-command.js";
import { useCommand } from "../../../app/use-command.js";
import { lazy, Suspense, useState, useEffect } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Database as DatabaseIcon,
  MoreHorizontal,
  Plus,
  Settings2,
  ArrowUp,
  ArrowDown,
  ArrowUpRight,
  Archive,
  Link2,
  FileText,
} from "lucide-react";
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
  DatabaseCreateSchema,
  DatabaseResultSchema,
  DatabaseCommandSchema,
  DatabaseRecordCreateSchema,
  DatabaseRecordCommandSchema,
  type Database,
  type DatabaseProperty,
  type DatabaseRecord,
  type DatabaseValues,
  type PageCard,
  type DatabaseView,
  type DatabaseViewCursor,
} from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { client, explain, getAccessToken } from "../../../api.js";
import { getRuntimeConfig } from "../../../runtime-config.js";
import "./database.css";
const Editor = lazy(() => import("@polka/editor").then((m) => ({ default: m.CollaborativeEditor })));
const names = {
  get text() {
    return tr("Текст");
  },
  get number() {
    return tr("Число");
  },
  get date() {
    return tr("Дата");
  },
  get select() {
    return tr("Выбор");
  },
  get multiselect() {
    return tr("Несколько вариантов");
  },
  get person() {
    return tr("Человек");
  },
  get checkbox() {
    return tr("Флажок");
  },
  get url() {
    return tr("Ссылка");
  },
} as const;
const recordPlurals = localPlurals;
function recordCountLabel(count: number) {
  const plural = recordPlurals.select(count);
  return plural === "one" ? tr("запись") : plural === "few" ? tr("записи") : tr("записей");
}
export type Container = React.RefObject<HTMLDivElement | null>;
export function OperationError({ error }: { error: Error | null }) {
  return (
    error && (
      <p role="alert">
        {explain(error, tr("Не удалось выполнить запрос"))}
        {(!(error instanceof ApiError) || error.status >= 500) &&
          tr(" Результат запроса неизвестен. Повторите ту же команду.")}
      </p>
    )
  );
}
export function PageDatabases({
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
  onSelect: (id: string) => void;
}) {
  const cache = useQueryClient(),
    [creating, setCreating] = useState(false),
    [title, setTitle] = useState("");
  const q = useQuery({
    queryKey: ["databases", page.id, me],
    queryFn: () => client.databases(page.id),
    refetchInterval: 15000,
  });
  const refresh = () => {
    for (const key of ["databases", "database", "database-records", "page", "page-children"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const create = useCommand(
    client.createDatabase.bind(client),
    (value) => {
      setSelected(DatabaseResultSchema.parse(value).id);
      setCreating(false);
      setTitle("");
      refresh();
    },
    refresh,
  );
  const active = q.data?.filter((d) => !d.archived) ?? [],
    current = selected ? q.data?.find((row) => row.id === selected) : active[0];
  useEffect(() => {
    if (!selected && current) setSelected(current.id, true);
  }, [selected, current, setSelected]);
  return (
    <section className="database-workspace" aria-label={tr("Реестры страницы")}>
      <header className="database-toolbar">
        <h3>
          <DatabaseIcon size={18} />
          {tr("Реестры")}
        </h3>
        {q.data && !!q.data.length && (
          <select
            aria-label={tr("Выбрать реестр")}
            value={current?.id ?? ""}
            onChange={(e) => setSelected(e.target.value)}
          >
            <option value="" disabled>
              {tr("Выбрать реестр")}
            </option>
            {q.data.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
                {d.archived ? tr(" · архив") : ""}
              </option>
            ))}
          </select>
        )}
        {current && page.canExport && !page.archived && !current.archived && (
          <ExportButton kind="database" id={current.id} title={current.title} me={me} container={container} />
        )}
        {page.canMove && (
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus size={14} />
            {tr("Новый реестр")}
          </Button>
        )}
      </header>
      {q.isPending && <p role="status">{tr("Загружаем реестры…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Реестры недоступны.")}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {q.isSuccess && !q.data.length && !selected && (
        <p className="database-empty">{tr("На странице пока нет реестров.")}</p>
      )}
      {q.isSuccess && selected && !current && <p role="status">{tr("Реестр недоступен.")}</p>}
      {current && !q.isError && (
        <DatabaseTable
          key={current.id}
          db={current}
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
          if (!create.isPending) setCreating(v);
        }}
      >
        <DialogContent container={container.current} className="database-field-dialog">
          <DialogHeader>
            <DialogTitle>{tr("Новый реестр")}</DialogTitle>
            <DialogDescription>
              {tr("Доступ наследуется от этой страницы. Каждая запись получает отдельную страницу.")}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              create.submit(
                DatabaseCreateSchema.parse({
                  commandId: crypto.randomUUID(),
                  payload: { sourcePageId: page.id, title },
                }),
              );
            }}
          >
            <label>
              {tr("Название реестра")}
              <Input
                autoFocus
                value={title}
                maxLength={200}
                required
                disabled={create.frozen}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <OperationError error={create.error} />
            <Button type="submit" disabled={create.isPending || !title.trim()}>
              {create.frozen ? tr("Повторить создание") : tr("Создать реестр")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
export type RecordCursor = string | DatabaseViewCursor | undefined;
export type RecordDataSource = {
  key: readonly unknown[];
  layout: DatabaseView["layout"];
  load: (
    cursor: RecordCursor,
    archived: boolean,
  ) => Promise<{
    records: DatabaseRecord[];
    total: number;
    nextCursor: RecordCursor | null;
    database: Database;
  }>;
  create: (input: Parameters<typeof client.createDatabaseRecord>[1]) => Promise<unknown>;
  change: (id: string, input: Parameters<typeof client.changeDatabaseRecord>[2]) => Promise<unknown>;
};
export function display(p: DatabaseProperty, value: DatabaseValues[string] | undefined, row: DatabaseRecord) {
  if (value === undefined || value === null) return "—";
  if (p.type === "date" && typeof value === "string") return formatDay(value);
  if (p.type === "checkbox") return value ? "✓" : tr("Нет");
  if (p.type === "person")
    return row.people.find((person) => person.id === value)?.name ?? tr("Учётная запись");
  if (["select", "multiselect"].includes(p.type))
    return (Array.isArray(value) ? value : [String(value)])
      .map((id) => p.options.find((o) => o.id === id)?.name ?? tr("Скрытый вариант"))
      .join(", ");
  return String(value);
}
export function useRegistryPeople(page: PageCard | undefined, me: string, enabled: boolean) {
  const members = useQuery({
    queryKey: ["members", page?.projectId],
    queryFn: () => client.members(page!.projectId!),
    enabled: enabled && !!page?.projectId,
  });
  const options = page?.projectId
    ? (members.data ?? [])
        .filter((m) => m.active && m.role !== "guest")
        .map((m) => ({ id: m.userId, name: m.name }))
    : page
      ? [{ id: me, name: tr("Вы") }]
      : [];
  return {
    options,
    loading: !!page?.projectId && members.isPending,
    failed: !!page?.projectId && members.isError,
    retry: () => void members.refetch(),
  };
}
export function DatabaseTable({
  db: initialDb,
  source,
  page,
  me,
  container,
  credentialVersion,
  onSelect,
  refresh,
}: {
  db: Database;
  source?: RecordDataSource | undefined;
  page: PageCard;
  me: string;
  container: Container;
  credentialVersion: number;
  onSelect: (id: string) => void;
  refresh: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null),
    [moreActions, setMoreActions] = useState(false),
    [compact, setCompact] = useState(true),
    [archive, setArchive] = useState(false),
    [manage, setManage] = useState(false),
    [create, setCreate] = useState(false),
    [record, setRecord] = useState<DatabaseRecord | null>(null),
    [cell, setCell] = useState<{ record: DatabaseRecord; field: DatabaseProperty } | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["database-records", initialDb.id, me, archive, ...(source?.key ?? [])],
    queryFn: async ({ pageParam }) => {
      if (source) return source.load(pageParam, archive);
      const result = await client.databaseRecords(initialDb.id, {
        archived: archive ? "true" : "false",
        ...(typeof pageParam === "string" ? { cursor: pageParam } : {}),
      });
      return { ...result, database: initialDb };
    },
    initialPageParam: undefined as RecordCursor,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 15000,
  });
  const db = source ? (q.data?.pages[0]?.database ?? initialDb) : initialDb,
    rows = q.data?.pages.flatMap((p) => p.records) ?? [],
    fields = db.properties.filter((p) => !p.archived);
  const total = q.data?.pages[0]?.total;
  const { options: peopleOptions } = useRegistryPeople(page, me, db.canEdit || db.canCreate);
  const newer = record ? (rows.find((r) => r.id === record.id) ?? record) : null;
  const renderCell = (row: DatabaseRecord, f: DatabaseProperty) =>
    db.canEdit && !row.archived ? (
      <button
        className="database-cell"
        title={display(f, row.values[f.id], row)}
        aria-label={tr("Изменить {0}: {1}", f.name, row.title)}
        aria-description={tr("Значение: {0}", display(f, row.values[f.id], row))}
        onClick={() => setCell({ record: row, field: f })}
      >
        {display(f, row.values[f.id], row)}
      </button>
    ) : (
      <span className="database-cell" title={display(f, row.values[f.id], row)}>
        {display(f, row.values[f.id], row)}
      </span>
    );
  return (
    <div className="database-content">
      <div className="database-toolbar">
        <span className="database-muted">
          {total === undefined ? "…" : total + " " + recordCountLabel(total)}
          {db.archived ? tr(" · реестр в архиве") : ""}
        </span>
        <div className="database-actions">
          {(!source || source.layout === "table") && (
            <Button
              className="registry-mobile-switch"
              variant={compact ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={compact}
              onClick={() => setCompact((value) => !value)}
            >
              {tr("Компактный вид")}
            </Button>
          )}
          {db.canCreate && (
            <Button size="sm" onClick={() => setCreate(true)}>
              <Plus size={14} />
              {tr("Новая запись")}
            </Button>
          )}
          <Button
            className="registry-mobile-switch"
            variant="ghost"
            size="icon-sm"
            aria-label={tr("Действия с реестром")}
            aria-expanded={moreActions}
            onClick={() => setMoreActions(!moreActions)}
          >
            <MoreHorizontal size={17} />
          </Button>
          <div className="registry-other-actions" data-open={moreActions}>
            <Button variant="ghost" size="sm" aria-pressed={archive} onClick={() => setArchive((v) => !v)}>
              <Archive size={14} />
              {archive ? tr("Активные записи") : tr("Архив записей")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const url = window.location.href;
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(tr("Ссылка скопирована"));
                } catch {
                  setCopied(url);
                }
              }}
            >
              <Link2 size={14} /> {tr("Скопировать ссылку")}
            </Button>
            {db.canManage && !source && (
              <Button variant="outline" size="sm" onClick={() => setManage(true)}>
                <Settings2 size={14} />
                {tr("Поля и настройки")}
              </Button>
            )}
          </div>
        </div>
      </div>
      {copied && (
        <p role="status" className="database-muted">
          {copied}
        </p>
      )}
      {q.isPending && <p role="status">{tr("Загружаем записи…")}</p>}
      {q.isError && (
        <p role="alert">
          {explain(q.error, tr("Записи недоступны"))}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {!q.isError && (!source || source.layout === "table") && (
        <div
          className="database-scroll"
          tabIndex={0}
          aria-label={tr("Таблица реестра")}
          data-compact={compact}
        >
          <table>
            <thead>
              <tr>
                <th>{tr("Название")}</th>
                {fields.map((f) => (
                  <th key={f.id} data-type={f.type}>
                    {f.name}
                    <span>{names[f.type]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <Button variant="ghost" className="database-record-title" onClick={() => setRecord(row)}>
                      <FileText size={15} />
                      {row.title}
                    </Button>
                  </td>
                  {fields.map((f) => (
                    <td key={f.id} data-field={f.name} data-type={f.type}>
                      {renderCell(row, f)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {q.isSuccess && !rows.length && (
            <p className="database-empty">
              {archive ? tr("Архив пуст") : tr("Пока нет записей. Добавьте первую.")}
            </p>
          )}
        </div>
      )}
      {!q.isError && source && source.layout !== "table" && (
        <div
          className={`database-${source.layout}`}
          aria-label={source.layout === "list" ? tr("Список реестра") : tr("Галерея реестра")}
        >
          {rows.map((row) => (
            <article key={row.id} className="database-view-record">
              <Button variant="ghost" className="database-record-title" onClick={() => setRecord(row)}>
                <FileText size={16} />
                {row.title}
              </Button>
              <dl>
                {fields.slice(0, 4).map((f) => (
                  <div key={f.id}>
                    <dt>{f.name}</dt>
                    <dd>{renderCell(row, f)}</dd>
                  </div>
                ))}
              </dl>
              {fields.length > 4 && (
                <Button variant="ghost" size="sm" onClick={() => setRecord(row)}>
                  {tr("Все поля ·")} {fields.length}
                </Button>
              )}
            </article>
          ))}
          {q.isSuccess && !rows.length && (
            <p className="database-empty">{tr("Нет записей по этим условиям.")}</p>
          )}
        </div>
      )}
      {q.hasNextPage && (
        <Button variant="outline" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {tr("Ещё записи")}
        </Button>
      )}
      {!q.isError && (
        <SchemaDialog
          db={db}
          open={manage && !source}
          onClose={() => setManage(false)}
          container={container}
          refresh={refresh}
        />
      )}
      {!q.isError && (
        <RecordDialog
          db={db}
          page={page}
          me={me}
          record={null}
          open={create}
          onClose={() => setCreate(false)}
          container={container}
          credentialVersion={credentialVersion}
          onSelect={onSelect}
          refresh={refresh}
          people={peopleOptions}
          source={source}
        />
      )}
      {newer && !q.isError && (
        <RecordDialog
          key={newer.id}
          db={db}
          page={page}
          me={me}
          record={newer}
          open={true}
          onClose={() => setRecord(null)}
          container={container}
          credentialVersion={credentialVersion}
          onSelect={onSelect}
          refresh={refresh}
          people={peopleOptions}
          source={source}
        />
      )}
      {cell && !q.isError && (
        <CellDialog
          key={cell.record.id + cell.field.id}
          db={db}
          row={rows.find((r) => r.id === cell.record.id) ?? cell.record}
          field={cell.field}
          onClose={() => setCell(null)}
          container={container}
          refresh={refresh}
          people={peopleOptions}
          source={source}
        />
      )}
    </div>
  );
}
export function ValueInput({
  field,
  value,
  onChange,
  people,
  disabled,
  calendarInline = false,
}: {
  field: DatabaseProperty;
  value: DatabaseValues[string] | undefined;
  onChange: (v: DatabaseValues[string]) => void;
  people: { id: string; name: string }[];
  disabled: boolean;
  calendarInline?: boolean;
}) {
  const label = field.name;
  if (field.type === "date")
    return (
      <TaskDateField
        key={field.id}
        value={typeof value === "string" ? value : null}
        onChange={onChange}
        disabled={disabled}
        label={label}
        calendarButtonLabel={tr("Календарь поля «{0}»", label)}
        calendarInline={calendarInline}
      />
    );
  if (field.type === "checkbox")
    return (
      <input
        type="checkbox"
        aria-label={label}
        checked={value === true}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    );
  if (field.type === "select" || field.type === "multiselect" || field.type === "person") {
    const options =
      field.type === "person"
        ? people
        : field.options.map((o) => ({
            id: o.id,
            name: o.name + (o.archived ? tr(" · скрыт") : ""),
            archived: o.archived,
          }));
    return (
      <select
        aria-label={label}
        multiple={field.type === "multiselect"}
        value={
          field.type === "multiselect"
            ? Array.isArray(value)
              ? value
              : []
            : typeof value === "string"
              ? value
              : ""
        }
        disabled={disabled}
        onChange={(e) =>
          onChange(
            field.type === "multiselect"
              ? Array.from(e.target.selectedOptions).map((o) => o.value).length
                ? Array.from(e.target.selectedOptions).map((o) => o.value)
                : null
              : e.target.value || null,
          )
        }
      >
        {field.type !== "multiselect" && <option value="">{tr("Без значения")}</option>}
        {field.type === "person" && typeof value === "string" && !options.some((o) => o.id === value) && (
          <option value={value} disabled>
            {tr("Недоступный участник")}
          </option>
        )}
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={"archived" in o && o.archived === true}>
            {o.name}
          </option>
        ))}
      </select>
    );
  }
  return (
    <Input
      aria-label={label}
      type={field.type === "number" ? "number" : field.type === "url" ? "url" : "text"}
      step={field.type === "number" ? "any" : undefined}
      maxLength={2000}
      value={typeof value === "string" || typeof value === "number" ? value : ""}
      disabled={disabled}
      onChange={(e) =>
        onChange(!e.target.value ? null : field.type === "number" ? Number(e.target.value) : e.target.value)
      }
    />
  );
}
function CellDialog({
  db,
  source,
  row,
  field,
  onClose,
  container,
  refresh,
  people,
}: {
  db: Database;
  source?: RecordDataSource | undefined;
  row: DatabaseRecord;
  field: DatabaseProperty;
  onClose: () => void;
  container: Container;
  refresh: () => void;
  people: { id: string; name: string }[];
}) {
  const [value, setValue] = useState(row.values[field.id] ?? null),
    op = useCommand(
      (input: Parameters<typeof client.changeDatabaseRecord>[2]) =>
        source ? source.change(row.id, input) : client.changeDatabaseRecord(db.id, row.id, input),
      () => {
        refresh();
        onClose();
      },
      refresh,
    );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !op.isPending) onClose();
      }}
    >
      <DialogContent container={container.current} className="database-field-dialog">
        <DialogHeader>
          <DialogTitle>{field.name}</DialogTitle>
          <DialogDescription>
            {row.title} · {names[field.type]}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            op.submit(
              DatabaseRecordCommandSchema.parse({
                commandId: crypto.randomUUID(),
                expectedVersion: row.version,
                expectedSchemaVersion: db.version,
                payload: { action: "values", values: { [field.id]: value } },
              }),
            );
          }}
        >
          <ValueInput
            field={field}
            value={value}
            onChange={setValue}
            people={people}
            disabled={op.frozen}
            calendarInline
          />
          <OperationError error={op.error} />
          <Button type="submit" disabled={op.isPending}>
            {op.frozen ? tr("Повторить сохранение") : tr("Сохранить значение")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
function RecordDialog({
  db,
  source,
  page,
  me: _me,
  record,
  open,
  onClose,
  container,
  credentialVersion,
  onSelect,
  refresh,
  people,
}: {
  db: Database;
  source?: RecordDataSource | undefined;
  page: PageCard;
  me: string;
  record: DatabaseRecord | null;
  open: boolean;
  onClose: () => void;
  container: Container;
  credentialVersion: number;
  onSelect: (id: string) => void;
  refresh: () => void;
  people: { id: string; name: string }[];
}) {
  const [title, setTitle] = useState(record?.title ?? ""),
    [values, setValues] = useState<DatabaseValues>({});
  const op = useCommand(
    (input: Parameters<typeof client.createDatabaseRecord>[1]) =>
      source ? source.create(input) : client.createDatabaseRecord(db.id, input),
    () => {
      setTitle("");
      setValues({});
      refresh();
      onClose();
    },
    refresh,
  );
  const edit = useCommand(
    (input: Parameters<typeof client.changeDatabaseRecord>[2]) =>
      source ? source.change(record!.id, input) : client.changeDatabaseRecord(db.id, record!.id, input),
    () => {
      refresh();
      onClose();
    },
    refresh,
  );
  const writable = db.canEdit && !record?.archived;
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !op.isPending && !edit.isPending) onClose();
      }}
    >
      <DialogContent container={container.current} className="database-record-dialog">
        <DialogHeader>
          <DialogTitle>{record ? record.title : tr("Новая запись")}</DialogTitle>
          <DialogDescription>
            {db.title} ·{" "}
            {record ? tr("Содержимое и поля записи") : tr("У записи будет своя страница с правами источника")}
          </DialogDescription>
        </DialogHeader>
        {!record ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              op.submit(
                DatabaseRecordCreateSchema.parse({
                  commandId: crypto.randomUUID(),
                  expectedSchemaVersion: db.version,
                  payload: { title, values },
                }),
              );
            }}
          >
            <label>
              {tr("Название записи")}
              <Input
                autoFocus
                required
                value={title}
                maxLength={200}
                disabled={op.frozen}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <div className="database-value-grid">
              {db.properties
                .filter((f) => !f.archived)
                .map((f) => {
                  const input = (
                    <ValueInput
                      key={f.id}
                      field={f}
                      value={values[f.id]}
                      onChange={(v) => setValues((old) => ({ ...old, [f.id]: v }))}
                      people={people}
                      disabled={op.frozen}
                    />
                  );
                  return f.type === "date" ? (
                    input
                  ) : (
                    <label key={f.id}>
                      {f.name}
                      {input}
                    </label>
                  );
                })}
            </div>
            <OperationError error={op.error} />
            <Button type="submit" disabled={op.isPending}>
              {op.frozen ? tr("Повторить создание") : tr("Создать запись")}
            </Button>
          </form>
        ) : (
          <>
            <div className="database-toolbar">
              <span className="database-muted">
                {record.archived ? tr("Запись в архиве") : tr("Страница записи")}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onSelect(record.pageId);
                }}
              >
                <ArrowUpRight size={14} />
                {tr("Открыть страницу")}
              </Button>
            </div>
            {writable && (
              <form
                className="database-title-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  edit.submit(
                    DatabaseRecordCommandSchema.parse({
                      commandId: crypto.randomUUID(),
                      expectedVersion: record.version,
                      expectedSchemaVersion: db.version,
                      payload: { action: "metadata", title, expectedPageVersion: record.pageVersion },
                    }),
                  );
                }}
              >
                <label>
                  {tr("Название записи")}
                  <Input
                    value={title}
                    required
                    maxLength={200}
                    disabled={edit.frozen}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </label>
                <Button variant="outline" type="submit" disabled={edit.isPending}>
                  {tr("Переименовать")}
                </Button>
              </form>
            )}
            <dl className="database-record-values">
              {db.properties
                .filter((f) => !f.archived)
                .map((f) => (
                  <div key={f.id}>
                    <dt>{f.name}</dt>
                    <dd>{display(f, record.values[f.id], record)}</dd>
                  </div>
                ))}
            </dl>
            {page.projectId && (
              <RecordTasks db={db} record={record} projectId={page.projectId} people={people} />
            )}
            {source && (
              <p className="database-muted">
                {tr(
                  "Содержимое открывается на исходной странице записи. Поля изменяются здесь с проверкой доступа к представлению и источнику.",
                )}
              </p>
            )}
            {!record.archived && !source && (
              <Suspense fallback={<p role="status">{tr("Открываем редактор…")}</p>}>
                <Editor
                  pageId={record.pageId}
                  url={getRuntimeConfig().collabURL}
                  getToken={getAccessToken}
                  credentialVersion={credentialVersion}
                  readOnly={!writable}
                  showHeading={false}
                  container={container}
                  media={{ metadata: (id) => client.file(id), bytes: (id) => client.downloadFile(id) }}
                />
              </Suspense>
            )}
            <OperationError error={edit.error} />
            {db.canManage && !db.archived && (
              <Button
                variant="outline"
                disabled={edit.isPending}
                onClick={() =>
                  edit.submit(
                    DatabaseRecordCommandSchema.parse({
                      commandId: crypto.randomUUID(),
                      expectedVersion: record.version,
                      expectedSchemaVersion: db.version,
                      payload: {
                        action: "archive",
                        archived: !record.archived,
                        expectedPageVersion: record.pageVersion,
                      },
                    }),
                  )
                }
              >
                {record.archived ? tr("Восстановить запись") : tr("В архив")}
              </Button>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
function SchemaDialog({
  db,
  open,
  onClose,
  container,
  refresh,
}: {
  db: Database;
  open: boolean;
  onClose: () => void;
  container: Container;
  refresh: () => void;
}) {
  const [title, setTitle] = useState(db.title),
    [name, setName] = useState(""),
    [type, setType] = useState<DatabaseProperty["type"]>("text"),
    [options, setOptions] = useState(""),
    [editing, setEditing] = useState<DatabaseProperty | null>(null);
  const op = useCommand(
    (input: Parameters<typeof client.changeDatabase>[1]) => client.changeDatabase(db.id, input),
    () => {
      setName("");
      setOptions("");
      refresh();
    },
    refresh,
  );
  const send = (payload: Parameters<typeof client.changeDatabase>[1]["payload"]) =>
    op.submit(
      DatabaseCommandSchema.parse({ commandId: crypto.randomUUID(), expectedVersion: db.version, payload }),
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !op.isPending) onClose();
      }}
    >
      <DialogContent
        container={container.current}
        className="database-schema-dialog"
        data-editing={!!editing}
      >
        <DialogHeader>
          <DialogTitle>{tr("Поля и настройки реестра")}</DialogTitle>
          <DialogDescription>
            {tr(
              "Переименование сохраняет значения. Тип существующего поля неизменяем; скрытие сохраняет данные и варианты.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="database-title-form"
          onSubmit={(e) => {
            e.preventDefault();
            send({ action: "metadata", title, archived: db.archived });
          }}
        >
          <label>
            {tr("Название реестра")}
            <Input
              value={title}
              required
              maxLength={200}
              disabled={op.frozen}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <Button type="submit" variant="outline" disabled={op.isPending}>
            {tr("Сохранить название")}
          </Button>
        </form>
        <div className="database-properties">
          {db.properties.map((f, i) => (
            <div key={f.id}>
              <Button
                variant="ghost"
                size="sm"
                disabled={db.archived || op.frozen}
                onClick={() => setEditing(f)}
              >
                {f.name}
                <span className="database-muted">
                  {names[f.type]}
                  {f.archived ? tr(" · скрыто") : ""} · {f.affectedRecords} {tr("записей")}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("Выше: {0}", f.name)}
                disabled={i === 0 || db.archived || op.frozen}
                onClick={() => {
                  const ids = db.properties.map((x) => x.id);
                  [ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!];
                  send({ action: "order", propertyIds: ids });
                }}
              >
                <ArrowUp size={14} />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("Ниже: {0}", f.name)}
                disabled={i === db.properties.length - 1 || db.archived || op.frozen}
                onClick={() => {
                  const ids = db.properties.map((x) => x.id);
                  [ids[i + 1], ids[i]] = [ids[i]!, ids[i + 1]!];
                  send({ action: "order", propertyIds: ids });
                }}
              >
                <ArrowDown size={14} />
              </Button>
            </div>
          ))}
        </div>
        {!db.archived && (
          <form
            className="database-add-field"
            onSubmit={(e) => {
              e.preventDefault();
              send({
                action: "add",
                name,
                type,
                options: ["select", "multiselect"].includes(type)
                  ? options
                      .split("\n")
                      .map((v) => v.trim())
                      .filter(Boolean)
                  : [],
              });
            }}
          >
            <label>
              {tr("Название поля")}
              <Input
                value={name}
                required
                maxLength={80}
                disabled={op.frozen}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {tr("Тип поля")}
              <select
                value={type}
                disabled={op.frozen}
                onChange={(e) => setType(e.target.value as DatabaseProperty["type"])}
              >
                {Object.entries(names).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {["select", "multiselect"].includes(type) && (
              <label>
                {tr("Варианты, по одному в строке")}
                <textarea value={options} disabled={op.frozen} onChange={(e) => setOptions(e.target.value)} />
              </label>
            )}
            <Button type="submit" disabled={op.isPending}>
              {tr("Добавить поле")}
            </Button>
          </form>
        )}
        <OperationError error={op.error} />
        {op.frozen && !op.isPending && (
          <Button onClick={() => send({ action: "metadata", title: db.title, archived: db.archived })}>
            {tr("Повторить команду")}
          </Button>
        )}
        <Button
          variant="outline"
          disabled={op.frozen}
          onClick={() => send({ action: "metadata", title: db.title, archived: !db.archived })}
        >
          {db.archived ? tr("Восстановить реестр") : tr("В архив реестр")}
        </Button>
        {editing && (
          <PropertyDialog
            key={editing.id}
            db={db}
            field={db.properties.find((f) => f.id === editing.id) ?? editing}
            onClose={() => setEditing(null)}
            container={container}
            refresh={refresh}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
function PropertyDialog({
  db,
  field,
  onClose,
  container,
  refresh,
}: {
  db: Database;
  field: DatabaseProperty;
  onClose: () => void;
  container: Container;
  refresh: () => void;
}) {
  const [name, setName] = useState(field.name),
    [archived, setArchived] = useState(field.archived),
    [options, setOptions] = useState<{ id?: string; name: string; archived: boolean }[]>(field.options),
    [newOption, setNewOption] = useState(""),
    [confirmed, setConfirmed] = useState(false);
  const destructive =
      (!field.archived && archived) ||
      field.options.some((o) => !o.archived && options.find((x) => x.id === o.id)?.archived),
    requiresConfirm = destructive && field.affectedRecords > 0;
  const op = useCommand(
    (input: Parameters<typeof client.changeDatabase>[1]) => client.changeDatabase(db.id, input),
    () => {
      refresh();
      onClose();
    },
    refresh,
  );
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !op.isPending) onClose();
      }}
    >
      <DialogContent container={container.current} className="database-field-dialog">
        <DialogHeader>
          <DialogTitle>{tr("Изменить поле")}</DialogTitle>
          <DialogDescription>
            {names[field.type]} · {field.affectedRecords}{" "}
            {tr("заполненных записей. Значения сохранятся после скрытия.")}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            op.submit(
              DatabaseCommandSchema.parse({
                commandId: crypto.randomUUID(),
                expectedVersion: db.version,
                payload: {
                  action: "update",
                  propertyId: field.id,
                  name,
                  archived,
                  options,
                  confirmAffected: field.affectedRecords,
                },
              }),
            );
          }}
        >
          <label>
            {tr("Название поля")}
            <Input
              value={name}
              required
              maxLength={80}
              disabled={op.frozen}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="database-checkbox">
            <input
              type="checkbox"
              checked={archived}
              disabled={op.frozen}
              onChange={(e) => {
                setArchived(e.target.checked);
                setConfirmed(false);
              }}
            />
            {tr("Скрыть поле")}
          </label>
          {options.map((o, i) => (
            <div className="database-option" key={o.id ?? i}>
              <Input
                aria-label={tr("Вариант {0}", i + 1)}
                value={o.name}
                maxLength={80}
                required
                disabled={op.frozen}
                onChange={(e) =>
                  setOptions((old) => old.map((v, k) => (k === i ? { ...v, name: e.target.value } : v)))
                }
              />
              <label>
                <input
                  type="checkbox"
                  checked={o.archived}
                  disabled={op.frozen}
                  onChange={(e) => {
                    setOptions((old) =>
                      old.map((v, k) => (k === i ? { ...v, archived: e.target.checked } : v)),
                    );
                    setConfirmed(false);
                  }}
                />
                {tr("Скрыт")}
              </label>
            </div>
          ))}
          {["select", "multiselect"].includes(field.type) && (
            <div className="database-option">
              <Input
                aria-label={tr("Новый вариант")}
                value={newOption}
                maxLength={80}
                disabled={op.frozen}
                onChange={(e) => setNewOption(e.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={op.frozen || !newOption.trim() || options.length >= 100}
                onClick={() => {
                  setOptions((old) => [...old, { name: newOption.trim(), archived: false }]);
                  setNewOption("");
                }}
              >
                {tr("Добавить вариант")}
              </Button>
            </div>
          )}
          {requiresConfirm && (
            <label className="database-checkbox">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                disabled={op.frozen}
              />
              {tr("Подтверждаю скрытие:")} {field.affectedRecords} {tr("заполненных записей")}
            </label>
          )}
          <OperationError error={op.error} />
          <Button type="submit" disabled={op.isPending || (requiresConfirm && !confirmed)}>
            {op.frozen ? tr("Повторить сохранение") : tr("Сохранить поле")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
