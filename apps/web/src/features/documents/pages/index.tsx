import { localDateFormat, tr } from "@polka/ui/locale";
import { ExportButton } from "../../migration/basicexport/index.js";
import {
  PageCreateSchema,
  PageFromTemplateSchema,
  PageCommandSchema,
  type PageFromTemplate,
} from "@polka/contracts";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronRight,
  FileText,
  BookOpen,
  Lightbulb,
  BriefcaseBusiness,
  Code2,
  NotebookPen,
  Plus,
  Settings2,
  Link2,
  ArrowUpRight,
  ChevronDown,
  ListTree,
  MoreHorizontal,
  Paperclip,
  Table2,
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
import type { PageCard, PageCreate, PageCommand, Project } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { client, explain, getAccessToken } from "../../../api.js";
import { getRuntimeConfig } from "../../../runtime-config.js";
import { FavoriteButton, MarkRecent } from "../../inbox/personal.js";
import "./pages.css";
import type { OpenDocument, PageDataLocation } from "../../../app/workspace-location.js";
import { PageDatabases } from "../../databases/database/index.js";
import { PageDatabaseViews } from "../../databases/dbviews/index.js";
import {
  SavePageTemplate,
  TemplatePicker,
  TemplateCloneProgress,
  templateReference,
  templateValue,
} from "../templates/index.js";
import type { DocumentSelection, RevealCommentAnchor } from "@polka/editor";
import { PageCommentPanel } from "../comments/index.js";
import { PageVersionPanel } from "../docversions/index.js";
import { PageAttachments } from "../../files/upload/index.js";
const documentMedia = {
  metadata: (id: string) => client.file(id),
  bytes: (id: string) => client.downloadFile(id),
};
const Editor = lazy(() => import("@polka/editor").then((m) => ({ default: m.CollaborativeEditor })));
const pageDate = localDateFormat({ day: "numeric", month: "short", year: "numeric" });
const icons = {
  page: FileText,
  book: BookOpen,
  idea: Lightbulb,
  briefcase: BriefcaseBusiness,
  code: Code2,
  note: NotebookPen,
};
const iconNames = {
  get page() {
    return tr("Страница");
  },
  get book() {
    return tr("Книга");
  },
  get idea() {
    return tr("Идея");
  },
  get briefcase() {
    return tr("Проект");
  },
  get code() {
    return tr("Код");
  },
  get note() {
    return tr("Заметка");
  },
};
const coverNames = {
  get none() {
    return tr("Без обложки");
  },
  get sand() {
    return tr("Тёплый песок");
  },
  get forest() {
    return tr("Лес");
  },
  get ocean() {
    return tr("Океан");
  },
  get lavender() {
    return tr("Лаванда");
  },
};
function PageIcon({ icon }: { icon: PageCard["icon"] }) {
  const Icon = icons[icon];
  return <Icon size={17} />;
}
function ScopeSelect({
  value,
  onChange,
  projects,
  label = tr("Пространство документов"),
  disabled = false,
  allowPersonal = true,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  projects: Project[];
  label?: string;
  disabled?: boolean;
  allowPersonal?: boolean;
}) {
  return (
    <select
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value || null)}
    >
      {allowPersonal && <option value="">{tr("Личная полка")}</option>}
      {projects
        .filter((p) => !p.archived)
        .map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
    </select>
  );
}
function Tree({
  projectId,
  parentId = null,
  selected,
  onSelect,
  depth = 0,
  showDates = false,
  excluded,
}: {
  projectId: string | null;
  parentId?: string | null;
  selected: string | null;
  onSelect: (id: string) => void;
  depth?: number;
  showDates?: boolean;
  excluded?: { id: string; subtree: boolean } | undefined;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const q = useInfiniteQuery({
    queryKey: ["page-children", projectId, parentId],
    queryFn: ({ pageParam }) =>
      client.pageChildren({
        ...(projectId ? { projectId } : {}),
        ...(parentId ? { parentId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = q.data?.pages.flatMap((p) => p.pages) ?? [];
  return (
    <div
      className="page-tree"
      role="group"
      aria-label={depth ? tr("Вложенные страницы") : tr("Страницы пространства")}
    >
      {q.isPending && <p role="status">{tr("Загружаем страницы…")}</p>}
      {q.isError && (
        <p role="alert">
          {tr("Дерево недоступно.")}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {!q.isError &&
        rows.map((row) => (
          <div key={row.id}>
            <div
              className="page-tree-row"
              data-selected={selected === row.id}
              style={{ paddingLeft: depth * 12 }}
            >
              {row.hasChildren && !(excluded?.id === row.id && excluded.subtree) ? (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={
                    expanded.includes(row.id) ? tr("Свернуть {0}", row.title) : tr("Раскрыть {0}", row.title)
                  }
                  aria-expanded={expanded.includes(row.id)}
                  onClick={() =>
                    setExpanded((current) =>
                      current.includes(row.id) ? current.filter((id) => id !== row.id) : [...current, row.id],
                    )
                  }
                >
                  <ChevronRight size={13} className={expanded.includes(row.id) ? "expanded" : ""} />
                </Button>
              ) : (
                <span className="page-tree-spacer" />
              )}
              <button
                className="page-tree-title"
                disabled={row.id === excluded?.id}
                title={row.id === excluded?.id ? tr("Текущая страница") : row.title}
                aria-current={selected === row.id ? "page" : undefined}
                onClick={() => onSelect(row.id)}
              >
                <PageIcon icon={row.icon} />
                <span>{row.title}</span>
                {showDates && (
                  <time
                    dateTime={row.updatedAt}
                    aria-label={tr("Дата изменения: {0}", pageDate.format(new Date(row.updatedAt)))}
                  >
                    {pageDate.format(new Date(row.updatedAt))}
                  </time>
                )}
              </button>
            </div>
            {expanded.includes(row.id) && depth < 15 && (
              <Tree
                projectId={projectId}
                parentId={row.id}
                selected={selected}
                onSelect={onSelect}
                depth={depth + 1}
                showDates={showDates}
                excluded={excluded}
              />
            )}
          </div>
        ))}
      {q.isSuccess && !rows.length && (
        <p className="page-muted">
          {depth ? tr("Нет вложенных страниц") : tr("В этом пространстве пока нет страниц.")}
        </p>
      )}
      {q.hasNextPage && (
        <Button variant="ghost" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {tr("Ещё страницы")}
        </Button>
      )}
    </div>
  );
}
export function PagesWorkspace({
  me,
  projects,
  pageId,
  dataLocation,
  onSelect,
  credentialVersion,
  container,
  initialProjectId = null,
  allowPersonal = true,
  onDocumentPending,
  onOpenTask,
}: {
  me: string;
  projects: Project[];
  pageId?: string | undefined;
  dataLocation: PageDataLocation;
  onSelect: OpenDocument;
  credentialVersion: number;
  container: React.RefObject<HTMLDivElement | null>;
  initialProjectId?: string | null;
  allowPersonal?: boolean;
  onDocumentPending: (pending: boolean) => void;
  onOpenTask: (id: string) => void;
}) {
  const [selectedScope, setProjectId] = useState<string | null>(initialProjectId),
    [creating, setCreating] = useState<{ parentId: string | null; projectId: string | null } | null>(null),
    [settings, setSettings] = useState(false),
    [documentSaved, setDocumentSaved] = useState(false);
  const [commentSelection, setCommentSelection] = useState<DocumentSelection | null>(null),
    [revealComment, setRevealComment] = useState<RevealCommentAnchor | null>(null);
  const [recovery, setRecovery] = useState<{ pageId: string; text: string } | null>(null);
  const recoverText = useCallback(
    (text: string) => {
      if (pageId) setRecovery({ pageId, text });
    },
    [pageId],
  );
  const recoveredText = recovery?.pageId === pageId ? recovery?.text : undefined;
  const editorPending = useRef(false);
  const updatePending = useCallback(
    (pending: boolean) => {
      editorPending.current = pending;
      onDocumentPending(pending || !!recoveredText);
    },
    [onDocumentPending, recoveredText],
  );
  useEffect(() => {
    if (!recoveredText) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    onDocumentPending(true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      onDocumentPending(editorPending.current);
    };
  }, [onDocumentPending, recoveredText]);
  const [libraryOpen, setLibraryOpen] = useState(false),
    [filesOpened, setFilesOpened] = useState(false);
  const dataTool = dataLocation.data;
  const setDataTool = (data: PageDataLocation["data"] | null) => {
    if (pageId && data !== dataTool) onSelect(pageId, data ? { data } : {});
  };
  const selectDataItem = (item: string, replace = false) => {
    if (pageId && dataTool) onSelect(pageId, { data: dataTool, item }, replace);
  };
  const actions = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    setLibraryOpen(false);
    setFilesOpened(false);
    setDocumentSaved(false);
    setCommentSelection(null);
    setRevealComment(null);
  }, [pageId]);
  const projectId =
    selectedScope ?? (allowPersonal ? null : (projects.find((project) => !project.archived)?.id ?? null));
  const canBrowse = allowPersonal || projectId !== null;
  const canCreate =
    projectId === null
      ? allowPersonal
      : projects.some(
          (project) =>
            project.id === projectId && !project.archived && project.capabilities.includes("create"),
        );
  const createProjects = projects.filter(
    (project) => !project.archived && project.capabilities.includes("create"),
  );
  const createOpener = useRef<HTMLElement | null>(null),
    settingsOpener = useRef<HTMLButtonElement | null>(null);
  const cache = useQueryClient();
  const q = useQuery({
    queryKey: ["page", pageId],
    queryFn: () => client.page(pageId!),
    enabled: !!pageId,
    refetchInterval: 15000,
  });
  const documentScope = q.data?.projectId;
  useEffect(() => {
    if (documentScope !== undefined && !q.isError) setProjectId(documentScope);
  }, [pageId, documentScope, q.isError]);
  const unavailable = q.isError && q.error instanceof ApiError && [403, 404].includes(q.error.status);
  useEffect(() => {
    const dismiss = (e: PointerEvent) => {
      if (!actions.current?.open || !(e.target instanceof Element)) return;
      if (!actions.current.contains(e.target) && !e.target.closest('[role="dialog"]'))
        actions.current.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const invalidate = () => {
    for (const key of ["page", "page-children", "page-links", "personal", "link-targets"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  return (
    <section className="pages-workspace" aria-label={tr("База знаний")}>
      <div className="page-library" role="navigation" aria-label={tr("Библиотека страниц")}>
        <div className="page-library-bar">
          {pageId ? (
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={libraryOpen}
              onClick={() => setLibraryOpen(!libraryOpen)}
            >
              <ListTree size={17} /> {tr("Страницы")} <ChevronDown size={14} />
            </Button>
          ) : (
            <h2>{tr("Страницы")}</h2>
          )}
          {(!pageId || libraryOpen) && canBrowse && (
            <ScopeSelect
              value={projectId}
              onChange={setProjectId}
              projects={projects}
              allowPersonal={allowPersonal}
            />
          )}
          {canCreate && (
            <Button
              variant={pageId ? "ghost" : "outline"}
              size="sm"
              onClick={(event) => {
                createOpener.current = event.currentTarget;
                setCreating({ parentId: null, projectId });
              }}
            >
              <Plus size={16} /> {tr("Новая страница")}
            </Button>
          )}
        </div>
        {(!pageId || libraryOpen) && (
          <div className="page-library-list">
            {canBrowse ? (
              <Tree
                showDates
                key={projectId ?? me}
                projectId={projectId}
                selected={pageId ?? null}
                onSelect={(id) => {
                  if (id === pageId) setLibraryOpen(false);
                  else onSelect(id);
                }}
              />
            ) : (
              <p className="page-muted">{tr("Документы появятся после вступления в проект.")}</p>
            )}
          </div>
        )}
      </div>
      {pageId && (
        <div className="page-reader">
          {recoveredText && (
            <section className="document-recovery" role="note" aria-label={tr("Локальный черновик")}>
              <p>{tr("Неподтверждённые фрагменты текста остались в этой вкладке.")}</p>
              <Button
                variant="outline"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([recoveredText], { type: "text/plain;charset=utf-8" }),
                  );
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = tr("Полка-черновик.txt");
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                {tr("Скачать черновик")}
              </Button>
            </section>
          )}
          {pageId && q.isPending && <p role="status">{tr("Открываем страницу…")}</p>}
          {unavailable && (
            <div role="alert" className="page-empty">
              <h2>{tr("Страница недоступна")}</h2>
              <p>{tr("Она могла быть перемещена, архивирована или права изменились.")}</p>
              <Button variant="outline" onClick={() => void q.refetch()}>
                {tr("Обновить")}
              </Button>
            </div>
          )}
          {q.isError && !unavailable && (
            <p role="alert">
              {tr("Не удалось обновить страницу. Открытый документ остаётся в этой вкладке.")}{" "}
              <Button variant="ghost" onClick={() => void q.refetch()}>
                {tr("Повторить")}
              </Button>
            </p>
          )}
          {q.data && !unavailable && (
            <>
              <MarkRecent me={me} kind="page" id={q.data.id} />
              {q.data.cover !== "none" && (
                <div className="page-cover" data-cover={q.data.cover} aria-label={coverNames[q.data.cover]} />
              )}
              <header className="page-heading">
                <div>
                  <div className="page-context">
                    {q.data.projectId
                      ? (projects.find((p) => p.id === q.data!.projectId)?.name ?? tr("Проект"))
                      : tr("Личная полка · видно только вам")}
                  </div>
                  {q.data.parentId && (
                    <Button
                      variant="link"
                      className="page-parent"
                      onClick={() => onSelect(q.data!.parentId!)}
                    >
                      {tr("К родительской странице")}
                    </Button>
                  )}
                  <h2>
                    <PageIcon icon={q.data.icon} />
                    {q.data.title}
                  </h2>
                </div>
                <div className="page-heading-actions">
                  <PageCommentPanel
                    key={`comments:${q.data.id}:${me}`}
                    page={q.data}
                    me={me}
                    saved={documentSaved}
                    selection={commentSelection}
                    onReveal={setRevealComment}
                    container={container}
                  />
                  <FavoriteButton me={me} kind="page" id={q.data.id} />
                  <details
                    className="page-more"
                    ref={actions}
                    key={q.data.id}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Escape" &&
                        actions.current?.open &&
                        e.target instanceof Node &&
                        actions.current.contains(e.target)
                      ) {
                        e.stopPropagation();
                        actions.current.open = false;
                        actions.current.querySelector("summary")?.focus();
                      }
                    }}
                  >
                    <summary aria-label={tr("Действия со страницей")} title={tr("Действия со страницей")}>
                      <MoreHorizontal size={20} />
                    </summary>
                    <div className="page-action-list">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDataTool("tables");
                          if (actions.current) actions.current.open = false;
                        }}
                      >
                        <Table2 size={15} /> {tr("Реестры и представления")}
                      </Button>
                      <PageVersionPanel
                        key={`versions:${q.data.id}`}
                        page={q.data}
                        me={me}
                        saved={documentSaved}
                        media={documentMedia}
                        container={container}
                      />
                      {q.data.canCreate && q.data.canExport && (
                        <SavePageTemplate
                          key={`template:${q.data.id}`}
                          page={q.data}
                          me={me}
                          saved={documentSaved}
                          container={container}
                        />
                      )}
                      {q.data.canCreate && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={tr("Создать вложенную страницу")}
                          onClick={(event) => {
                            createOpener.current = event.currentTarget;
                            setCreating({ parentId: q.data!.id, projectId: q.data!.projectId });
                          }}
                        >
                          <Plus size={15} /> {tr("Вложенная страница")}
                        </Button>
                      )}
                      {(q.data.canEdit || q.data.canMove) && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={tr("Настройки страницы")}
                          ref={settingsOpener}
                          onClick={() => setSettings(true)}
                        >
                          <Settings2 size={15} /> {tr("Настройки")}
                        </Button>
                      )}
                      {q.data.canExport && !q.data.archived && (
                        <ExportButton
                          key={q.data.id + me}
                          showLabel
                          kind="page"
                          id={q.data.id}
                          title={q.data.title}
                          me={me}
                          container={container}
                          saved={documentSaved}
                        />
                      )}
                    </div>
                  </details>
                </div>
              </header>
              {dataTool && (
                <div className="page-data-tools">
                  <div className="page-data-nav" role="navigation" aria-label={tr("Данные страницы")}>
                    <Button variant="ghost" size="sm" onClick={() => setDataTool(null)}>
                      <FileText size={15} /> {tr("К документу")}
                    </Button>
                    <Button
                      variant={dataTool === "tables" ? "outline" : "ghost"}
                      size="sm"
                      aria-pressed={dataTool === "tables"}
                      onClick={() => setDataTool("tables")}
                    >
                      {tr("Реестры")}
                    </Button>
                    <Button
                      variant={dataTool === "views" ? "outline" : "ghost"}
                      size="sm"
                      aria-pressed={dataTool === "views"}
                      onClick={() => setDataTool("views")}
                    >
                      {tr("Представления")}
                    </Button>
                  </div>
                  {dataTool === "tables" ? (
                    <PageDatabases
                      key={q.data.id}
                      page={q.data}
                      selected={dataLocation.item}
                      setSelected={selectDataItem}
                      me={me}
                      container={container}
                      credentialVersion={credentialVersion}
                      onSelect={onSelect}
                    />
                  ) : (
                    <PageDatabaseViews
                      key={q.data.id}
                      page={q.data}
                      selected={dataLocation.item}
                      setSelected={selectDataItem}
                      me={me}
                      container={container}
                      credentialVersion={credentialVersion}
                      onSelect={onSelect}
                    />
                  )}
                </div>
              )}
              <div className="page-editor" hidden={!!dataTool}>
                <Suspense fallback={<p role="status">{tr("Открываем редактор…")}</p>}>
                  <Editor
                    key={q.data.id}
                    pageId={q.data.id}
                    url={getRuntimeConfig().collabURL}
                    getToken={getAccessToken}
                    credentialVersion={credentialVersion}
                    readOnly={!q.data.canEdit}
                    showHeading={false}
                    onSaveState={setDocumentSaved}
                    onPendingChange={updatePending}
                    onRecoverText={recoverText}
                    onCommentSelection={setCommentSelection}
                    revealComment={revealComment}
                    container={container}
                    media={documentMedia}
                    attachments={(insert) => (
                      <details
                        className="page-attachment-tool"
                        onToggle={(event) => {
                          if (event.currentTarget.open) setFilesOpened(true);
                        }}
                      >
                        <summary>
                          <Paperclip size={15} /> {tr("Файлы страницы")} <ChevronDown size={14} />
                        </summary>
                        {filesOpened && (
                          <PageAttachments
                            pageId={q.data!.id}
                            me={me}
                            writable={q.data!.canAttach}
                            manage={q.data!.canMove}
                            {...(q.data!.canEdit && q.data!.canAttach ? { onInsert: insert } : {})}
                          />
                        )}
                      </details>
                    )}
                  />
                </Suspense>
              </div>
              {!dataTool && (
                <>
                  <LinkedData page={q.data} me={me} onOpen={setDataTool} />
                  <PageLinks page={q.data} onSelect={onSelect} onOpenTask={onOpenTask} />
                </>
              )}
            </>
          )}
        </div>
      )}
      {creating && (
        <CreatePageDialog
          me={me}
          projectId={creating.projectId}
          parentId={creating.parentId}
          returnFocus={createOpener}
          projects={createProjects}
          allowPersonal={allowPersonal}
          container={container}
          onClose={() => setCreating(null)}
          onCreated={(id) => {
            setCreating(null);
            invalidate();
            onSelect(id);
          }}
        />
      )}
      {settings && q.data && !q.isError && (
        <PageSettings
          me={me}
          key={q.data.id}
          page={q.data}
          returnFocus={settingsOpener}
          projects={projects}
          allowPersonal={allowPersonal}
          container={container}
          onClose={() => setSettings(false)}
          onSaved={() => {
            setSettings(false);
            invalidate();
          }}
        />
      )}
    </section>
  );
}
function CreatePageDialog({
  me,
  projectId,
  parentId,
  projects,
  allowPersonal,
  container,
  returnFocus,
  onClose,
  onCreated,
}: {
  projectId: string | null;
  parentId: string | null;
  projects: Project[];
  allowPersonal: boolean;
  container: React.RefObject<HTMLDivElement | null>;
  returnFocus: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onCreated: (id: string) => void;
  me: string;
}) {
  const storageKey = `polka.page.create.${me}.${projectId ?? "personal"}.${parentId ?? "root"}`;
  const [held, setHeld] = useState<PageCreate | PageFromTemplate | undefined>(() => {
    try {
      const value = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      const fromTemplate = PageFromTemplateSchema.safeParse(value);
      const parsed = fromTemplate.success ? fromTemplate : PageCreateSchema.safeParse(value);
      return parsed.success && parsed.data.payload.parentId === parentId ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  });
  const remember = (input: PageCreate | PageFromTemplate | undefined) => {
    setHeld(input);
    try {
      if (input) sessionStorage.setItem(storageKey, JSON.stringify(input));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* In-memory intent remains available for retry. */
    }
  };
  const [title, setTitle] = useState(held?.payload.title ?? ""),
    [scope, setScope] = useState(held ? held.payload.projectId : projectId),
    [error, setError] = useState(""),
    [template, setTemplate] = useState(templateValue(held && "template" in held ? held.template : null));
  const [cloneId, setCloneId] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (input: PageCreate | PageFromTemplate) =>
      "template" in input ? client.createPageFromTemplate(input) : client.createPage(input),
    onSuccess: (r) => {
      setError("");
      if ("cloneId" in r) {
        setCloneId(r.cloneId);
        return;
      }
      remember(undefined);
      onCreated(r.id);
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось создать страницу. Ввод сохранён.")));
      if (e instanceof ApiError && e.status < 500) remember(undefined);
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !m.isPending) onClose();
      }}
    >
      <DialogContent container={container} className="page-dialog" finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>{parentId ? tr("Вложенная страница") : tr("Новая страница")}</DialogTitle>
          <DialogDescription>
            {parentId
              ? tr("Доступ будет таким же, как у родительской страницы.")
              : scope
                ? tr("Страницу увидят участники проекта с доступом к документам.")
                : tr("На личной полке страницу увидите только вы.")}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (m.isPending || cloneId) return;
            const selected = templateReference(template);
            const input = held ?? {
              ...(selected ? { template: selected } : {}),
              commandId: crypto.randomUUID(),
              payload: { projectId: scope, parentId, title, icon: "page" as const, cover: "none" as const },
            };
            remember(input);
            m.mutate(input);
          }}
        >
          <label>
            {tr("Название")}
            <Input
              aria-label={tr("Название страницы")}
              placeholder={tr("Например, план переезда")}
              autoFocus
              maxLength={200}
              value={title}
              disabled={m.isPending || !!held}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {!parentId && (
            <label>
              {tr("Пространство")}
              <ScopeSelect
                value={scope}
                onChange={(id) => {
                  setScope(id);
                  setTemplate("");
                }}
                projects={projects}
                allowPersonal={allowPersonal}
                disabled={m.isPending || !!held}
              />
            </label>
          )}
          <TemplatePicker
            me={me}
            projectId={scope}
            value={template}
            onChange={setTemplate}
            disabled={m.isPending || !!held}
          />
          {error && <p role="alert">{error}</p>}
          {cloneId ? (
            <TemplateCloneProgress
              id={cloneId}
              me={me}
              onCreated={(id) => {
                remember(undefined);
                onCreated(id);
              }}
              onCancelled={() => {
                remember(undefined);
                onClose();
              }}
              onRestart={() => {
                remember(undefined);
                setCloneId(null);
                setError("");
              }}
            />
          ) : (
            <Button type="submit" disabled={m.isPending || !title.trim()}>
              {m.isPending ? tr("Создаём…") : held ? tr("Повторить создание") : tr("Создать страницу")}
            </Button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
function PageSettings({
  me,
  page,
  projects,
  allowPersonal,
  container,
  returnFocus,
  onClose,
  onSaved,
}: {
  page: PageCard;
  projects: Project[];
  allowPersonal: boolean;
  container: React.RefObject<HTMLDivElement | null>;
  returnFocus: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  onSaved: () => void;
  me: string;
}) {
  const storageKey = `polka.page.edit.${me}.${page.id}`;
  const [held, setHeld] = useState<PageCommand | undefined>(() => {
    try {
      const parsed = PageCommandSchema.safeParse(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  });
  const remember = (input: PageCommand | undefined) => {
    setHeld(input);
    try {
      if (input) sessionStorage.setItem(storageKey, JSON.stringify(input));
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* Keep in-memory command for retry. */
    }
  };
  const pending = held?.payload;
  const [tab, setTab] = useState<"metadata" | "move" | "link">(
      pending && pending.action !== "archive" ? pending.action : page.canEdit ? "metadata" : "move",
    ),
    [title, setTitle] = useState(pending?.action === "metadata" ? pending.title : page.title),
    [icon, setIcon] = useState(pending?.action === "metadata" ? pending.icon : page.icon),
    [cover, setCover] = useState(pending?.action === "metadata" ? pending.cover : page.cover),
    [destination, setDestination] = useState(pending?.action === "move" ? pending.projectId : page.projectId),
    [parentId, setParentId] = useState<string | null>(pending?.action === "move" ? pending.parentId : null),
    [targetId, setTargetId] = useState<string | null>(pending?.action === "link" ? pending.targetId : null),
    [version, setVersion] = useState(held?.expectedVersion ?? page.version),
    [error, setError] = useState("");
  const reload = useMutation({
    mutationFn: () => client.page(page.id),
    onSuccess: (r) => {
      setVersion(r.version);
      remember(undefined);
      setError(tr("Версия обновлена; ваши правки сохранены в форме."));
    },
    onError: (e) => setError(explain(e, tr("Не удалось обновить версию."))),
  });
  const m = useMutation({
    mutationFn: (input: PageCommand) => client.editPage(page.id, input),
    onSuccess: () => {
      remember(undefined);
      onSaved();
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось изменить страницу. Ввод сохранён.")));
      if (e instanceof ApiError && e.status < 500) remember(undefined);
    },
  });
  const busy = m.isPending || reload.isPending,
    locked = busy || !!held;
  const send = (payload: PageCommand["payload"]) => {
    const input = held ?? { commandId: crypto.randomUUID(), expectedVersion: version, payload };
    remember(input);
    m.mutate(input);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent container={container} className="page-dialog" finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>{tr("Настройки страницы")}</DialogTitle>
          <DialogDescription>{page.title}</DialogDescription>
        </DialogHeader>
        <div role="navigation" aria-label={tr("Настройки документа")} className="page-settings-tabs">
          {page.canEdit && (
            <Button
              variant={tab === "metadata" ? "outline" : "ghost"}
              disabled={locked}
              onClick={() => setTab("metadata")}
            >
              {tr("Оформление")}
            </Button>
          )}
          {page.canMove && (
            <Button
              variant={tab === "move" ? "outline" : "ghost"}
              disabled={locked}
              onClick={() => setTab("move")}
            >
              {tr("Переместить")}
            </Button>
          )}
          {page.canEdit && (
            <Button
              variant={tab === "link" ? "outline" : "ghost"}
              disabled={locked}
              onClick={() => setTab("link")}
            >
              {tr("Связать")}
            </Button>
          )}
        </div>
        {tab === "metadata" && page.canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send({ action: "metadata", title, icon, cover });
            }}
          >
            <label>
              {tr("Название")}
              <Input
                aria-label={tr("Название страницы")}
                value={title}
                maxLength={200}
                disabled={locked}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <div className="page-settings-grid">
              <label>
                {tr("Иконка")}
                <select
                  aria-label={tr("Иконка страницы")}
                  disabled={locked}
                  value={icon}
                  onChange={(e) => setIcon(e.target.value as typeof icon)}
                >
                  {Object.entries(iconNames).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tr("Обложка")}
                <select
                  aria-label={tr("Обложка страницы")}
                  disabled={locked}
                  value={cover}
                  onChange={(e) => setCover(e.target.value as typeof cover)}
                >
                  {Object.entries(coverNames).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button type="submit" disabled={locked || !title.trim()}>
              {tr("Сохранить оформление")}
            </Button>
          </form>
        )}
        {(tab === "move" || tab === "link") && (
          <div className="page-destination">
            <ScopeSelect
              value={destination}
              onChange={(id) => {
                setDestination(id);
                setParentId(null);
                setTargetId(null);
              }}
              projects={projects}
              disabled={locked}
              label={tr("Пространство назначения")}
              allowPersonal={allowPersonal}
            />
            <p>
              {tab === "move"
                ? tr(
                    "Страница и её вложенные документы будут перенесены вместе. Права изменятся по новому пространству.",
                  )
                : tr("Выберите доступную страницу для ссылки.")}
            </p>
            {tab === "move" && (
              <Button
                variant={parentId ? "ghost" : "outline"}
                disabled={locked}
                onClick={() => setParentId(null)}
              >
                {tr("В корень пространства")}
              </Button>
            )}
            <div className={locked ? "page-picker locked" : "page-picker"}>
              <Tree
                key={destination ?? "personal"}
                projectId={destination}
                excluded={{ id: page.id, subtree: tab === "move" }}
                selected={tab === "move" ? parentId : targetId}
                onSelect={(id) => {
                  if (!locked) {
                    if (tab === "move") setParentId(id);
                    else setTargetId(id);
                  }
                }}
              />
            </div>
            <Button
              disabled={locked || (tab === "link" && !targetId)}
              onClick={() =>
                tab === "move"
                  ? send({ action: "move", projectId: destination, parentId, beforeId: null })
                  : send({ action: "link", targetId: targetId!, remove: false })
              }
            >
              {tab === "move" ? tr("Переместить страницу") : tr("Добавить ссылку")}
            </Button>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {held && !busy && <Button onClick={() => m.mutate(held)}>{tr("Повторить команду")}</Button>}
        {error && !held && (
          <Button variant="outline" disabled={busy} onClick={() => reload.mutate()}>
            {tr("Обновить версию страницы")}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
function LinkedData({
  page,
  me,
  onOpen,
}: {
  page: PageCard;
  me: string;
  onOpen: (tool: "tables" | "views") => void;
}) {
  const tables = useQuery({ queryKey: ["databases", page.id, me], queryFn: () => client.databases(page.id) });
  const views = useQuery({
    queryKey: ["database-views", page.id, me],
    queryFn: () => client.databaseViews(page.id),
  });
  const hasTables = !tables.isError && tables.data?.some((item) => !item.archived);
  const hasViews = !views.isError && views.data?.some((item) => !item.archived);
  if (!hasTables && !hasViews) return null;
  return (
    <div className="page-linked-data">
      {hasTables && (
        <Button variant="ghost" size="sm" onClick={() => onOpen("tables")}>
          <Table2 size={15} /> {tr("Реестры страницы")}
        </Button>
      )}
      {hasViews && (
        <Button variant="ghost" size="sm" onClick={() => onOpen("views")}>
          <ListTree size={15} /> {tr("Представления страницы")}
        </Button>
      )}
    </div>
  );
}
function PageLinks({
  page,
  onSelect,
  onOpenTask,
}: {
  page: PageCard;
  onSelect: (id: string) => void;
  onOpenTask: (id: string) => void;
}) {
  const q = useQuery({ queryKey: ["page-links", page.id], queryFn: () => client.pageLinks(page.id) });
  if (q.isPending || (q.isSuccess && !q.data.links.length && !q.data.backlinks.length)) return null;
  return (
    <footer className="page-links">
      <h3>
        <Link2 size={15} />
        {tr("Связанные материалы")}
      </h3>
      {q.isError && (
        <p role="alert">
          {tr("Связи недоступны.")}{" "}
          <Button variant="ghost" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {q.data && !q.isError && (
        <div className="page-link-groups">
          {(["links", "backlinks"] as const)
            .filter((kind) => q.data[kind].length)
            .map((kind) => (
              <div key={kind}>
                <b>{kind === "links" ? tr("Ссылается на") : tr("Ссылаются сюда")}</b>
                {q.data[kind].map((ref) => (
                  <Button
                    key={ref.type + ref.id}
                    variant="link"
                    onClick={() => (ref.type === "page" ? onSelect(ref.id) : onOpenTask(ref.key ?? ref.id))}
                  >
                    <ArrowUpRight size={14} />
                    {ref.title}
                  </Button>
                ))}
              </div>
            ))}
        </div>
      )}
    </footer>
  );
}
