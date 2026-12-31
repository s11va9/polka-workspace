import { tr } from "@polka/ui/locale";
import { useProfileLanguage } from "./language.js";
import {
  useCallback,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from "react";
import { useQuery, useIsMutating } from "@tanstack/react-query";
import { TaskRef } from "@polka/contracts";
import { Link, useRouterState, useNavigate, useBlocker } from "@tanstack/react-router";
import type { User } from "oidc-client-ts";
import {
  Search,
  FileText,
  LayoutGrid,
  NotebookPen,
  ChartGantt,
  Clock3,
  CircleUserRound,
  UsersRound,
  CalendarDays,
  LogOut,
  ShieldCheck,
  BriefcaseBusiness,
  PanelLeftClose,
  Menu,
  Sun,
  Moon,
  Archive,
  ChevronDown,
  Users,
  Plus,
  Mail,
  CheckCheck,
  Star,
  LoaderCircle,
} from "lucide-react";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@polka/ui/shadcn";
import { client } from "../api.js";
import { formatCount } from "../features/shared/format.js";
import { auth } from "../auth.js";
import { NotificationCenter } from "../features/notifications/notify/index.js";
import { useRealtime } from "../features/messages/realtime/index.js";
import { EmptyShelf, ProjectArchive, ProjectNavigation } from "../features/workspace/shelf.js";
import { ProjectArchiveDialog } from "../features/workspace/project-actions.js";
import { PersonLink, initials } from "../features/identity/person-link.js";
import { BoardTab } from "../features/views/board/tab.js";
import { TaskSurface, boardSaveKey, type TaskDraft } from "../features/tasks/task-surface.js";
import { ProjectInvitations, MyInvitations } from "../features/invitations/invitations.js";
import { TaskDraftAutosaves, useCardDrafts } from "../features/tasks/task-autosave.js";
import { MyWork, PersonalShelf, FavoriteButton, MarkRecent } from "../features/inbox/personal.js";
import { initialTheme } from "./theme.js";
import { SidebarResize, useSidebarWidth } from "./sidebar-resize.js";
import {
  workspaceSection,
  type Section,
  type View,
  type WorkspaceSearch,
  type OpenDocument,
} from "./workspace-location.js";
import "@polka/ui/shadcn.css";
import "./shell.css";
import "../features/views/board/board.css";
import "../features/views/table/table.css";
import "../features/inbox/personal.css";
import type { StructureDrafts } from "../features/tasks/structure.js";
const Teams = lazy(() => import("../features/identity/teams.js").then((m) => ({ default: m.Teams })));
const PersonPage = lazy(() =>
  import("../features/identity/profile.js").then((m) => ({ default: m.PersonPage })),
);
const ProjectsOverview = lazy(() =>
  import("../features/workspace/overview.js").then((m) => ({ default: m.ProjectsOverview })),
);
const Administration = lazy(() =>
  import("../features/identity/admin.js").then((m) => ({ default: m.Administration })),
);
const SearchPalette = lazy(() =>
  import("../features/search/search/index.js").then((m) => ({ default: m.SearchPalette })),
);
const ProjectTimeReport = lazy(() =>
  import("../features/time/estimates/index.js").then((m) => ({ default: m.ProjectTimeReport })),
);
const PagesWorkspace = lazy(() =>
  import("../features/documents/pages/index.js").then((m) => ({ default: m.PagesWorkspace })),
);
const Members = lazy(() => import("../features/identity/members.js").then((m) => ({ default: m.Members })));
const TaskCardPanel = lazy(() =>
  import("../features/tasks/task-card.js").then((m) => ({ default: m.TaskCardPanel })),
);

const labels: Record<Section, string> = {
  get projects() {
    return tr("Проекты и задачи");
  },
  get overview() {
    return tr("Проекты и задачи");
  },
  get teams() {
    return tr("Команды");
  },
  get profile() {
    return tr("Профиль");
  },
  get "project-archive"() {
    return tr("Архив проектов");
  },
  get mywork() {
    return tr("Моя работа");
  },
  get favorites() {
    return tr("Избранное");
  },
  get docs() {
    return tr("База знаний");
  },
  get admin() {
    return tr("Администрирование");
  },
  get invitations() {
    return tr("Приглашения");
  },
};
const sectionIcons = {
  projects: LayoutGrid,
  overview: LayoutGrid,
  teams: UsersRound,
  profile: CircleUserRound,
  "project-archive": Archive,
  mywork: CheckCheck,
  favorites: Star,
  docs: NotebookPen,
  admin: ShieldCheck,
  invitations: Mail,
};
const secondaryViews = [
  {
    view: "calendar",
    get label() {
      return tr("Календарь");
    },
    Icon: CalendarDays,
  },
  {
    view: "gantt",
    get label() {
      return tr("Гантт");
    },
    Icon: ChartGantt,
  },
  {
    view: "time",
    get label() {
      return tr("Время");
    },
    Icon: Clock3,
  },
  {
    view: "members",
    get label() {
      return tr("Участники");
    },
    Icon: Users,
  },
  {
    view: "documents",
    get label() {
      return tr("Документы");
    },
    Icon: FileText,
  },
] as const;
// A board change waiting for the server: a quiet spinner next to the project name instead of a line of
// text above the board. The live region stays mounted so screen readers hear the start of saving.
function SavingIndicator() {
  const saving = useIsMutating({ mutationKey: boardSaveKey }) > 0;
  return (
    <span className="shell-saving" role="status" title={saving ? tr("Сохраняем изменения…") : undefined}>
      {saving && (
        <>
          <LoaderCircle size={16} aria-hidden="true" />
          <span className="sr-only">{tr("Сохраняем изменения…")}</span>
        </>
      )}
    </span>
  );
}
function State({
  children,
  error = false,
  retry,
}: {
  children: ReactNode;
  error?: boolean;
  retry?: () => void;
}) {
  return (
    <div
      className={`shell-state ${error ? "shell-error" : ""}`}
      role={error ? "alert" : undefined}
      aria-live="polite"
    >
      <p>{children}</p>
      {retry && (
        <Button variant="outline" onClick={retry}>
          {tr("Повторить")}
        </Button>
      )}
    </div>
  );
}
export function Workspace({ user }: { user: User }) {
  const navigate = useNavigate();
  const root = useRef<HTMLDivElement>(null);
  const projectHeading = useRef<HTMLHeadingElement>(null);
  const archiveOpener = useRef<HTMLElement>(null);
  const [archiveRequest, setArchiveRequest] = useState<{ id: string; archived: boolean } | null>(null);
  const searchOpener = useRef<HTMLElement | null>(null);
  const mobileOpener = useRef<HTMLButtonElement>(null);
  const location = useRouterState({ select: (state) => state.location });
  const taskSearch = location.search;
  const section = workspaceSection(location.pathname, taskSearch);
  const view = taskSearch.view ?? "board";
  const secondaryView = secondaryViews.find((entry) => entry.view === view);
  const sidebar = useSidebarWidth(user.profile.sub);
  const documentPending = useRef(false);
  const onDocumentPending = useCallback((pending: boolean) => {
    documentPending.current = pending;
  }, []);
  const [leavingSession, setLeavingSession] = useState(false);
  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: false,
    shouldBlockFn: ({ current, next }) =>
      documentPending.current &&
      (current.pathname !== next.pathname ||
        current.search.page !== next.search.page ||
        workspaceSection(current.pathname, current.search) !== workspaceSection(next.pathname, next.search) ||
        current.search.view !== next.search.view ||
        current.search.project !== next.search.project),
  });
  const [projectId, setProjectId] = useState(() => {
    try {
      const id = localStorage.getItem("polka.project." + user.profile.sub);
      return id && /^[a-f0-9-]{36}$/.test(id) ? id : "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    try {
      if (projectId) localStorage.setItem("polka.project." + user.profile.sub, projectId);
      else localStorage.removeItem("polka.project." + user.profile.sub);
    } catch {
      /* Optional navigation preference; server ACL always applies. */
    }
  }, [projectId, user.profile.sub]);
  const [boardIds, setBoardIds] = useState<Record<string, string>>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem("polka.boards." + user.profile.sub) ?? "{}");
      return typeof value === "object" && value !== null && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).filter(
              ([k, v]) => typeof v === "string" && /^[a-f0-9-]{36}$/.test(k) && /^[a-f0-9-]{36}$/.test(v),
            ),
          )
        : {};
    } catch {
      return {};
    }
  });
  const rememberBoard = useCallback(
    (project: string, id: string) => {
      setBoardIds((cur) => {
        if (cur[project] === id) return cur;
        const next = { ...cur, [project]: id };
        try {
          localStorage.setItem("polka.boards." + user.profile.sub, JSON.stringify(next));
        } catch {
          /* Selection persistence is optional. */
        }
        return next;
      });
    },
    [user.profile.sub],
  );
  const [taskDrafts, setTaskDrafts] = useState<Record<string, TaskDraft>>({});
  const [theme, setTheme] = useState(initialTheme);
  const { collapsed, toggleCollapsed } = sidebar;
  const searchShortcut = /Mac|iPhone|iPad|iPod/i.test(navigator.platform) ? "⌘ K" : "Ctrl+K";
  const [mobileOpen, setMobileOpen] = useState(false);
  const [detailProject, setDetailProject] = useState<string>();
  const projectBar = useRef<HTMLDivElement>(null);
  const detailsOpener = useRef<HTMLButtonElement>(null);
  const [structureDrafts, setStructureDrafts] = useState<StructureDrafts>({});
  // Mount search on first use, then keep it mounted for dialog exit and focus restoration.
  const [searchOpen, setSearchOpen] = useState<boolean | null>(null);
  const taskId = taskSearch.task ?? null;
  const standalone = section === "projects" && !taskSearch.project && !taskSearch.view && !!taskId;
  // Start the card request alongside the shelf and the lazy dialog chunk.
  // A standalone URL has no return route until its task identifies the board.
  const validRef = !!taskId && TaskRef.safeParse(taskId).success;
  const task = useQuery({
    queryKey: ["task-card", taskId],
    queryFn: () => client.task(taskId!),
    enabled: validRef,
  });
  const source = standalone && task.isSuccess ? task.data : undefined;
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => client.projects() });
  const awaitingSource =
    standalone &&
    validRef &&
    ((task.isPending && !task.isPaused) || (source && projects.isPending && !projects.isPaused));
  const [cardDrafts, setCardDrafts] = useCardDrafts(user.profile.sub);
  const setTaskId = (ref: string | null) => {
    // A standalone task link has no return route. Pin its actual project on close,
    // including archived projects that are intentionally absent from the default shelf.
    void navigate({
      to: location.pathname === "/invitations" ? "/invitations" : "/",
      search: ({ task: _oldTask, ...context }) => {
        if (ref) return { ...context, task: ref };
        if (!source || !projects.data?.some((p) => p.id === source.projectId)) return context;
        return {
          ...context,
          project: source.projectId,
          ...(!source.parentId && source.boardId ? { board: source.boardId } : {}),
        };
      },
      replace: !ref,
    });
  };
  const profile = useQuery({ queryKey: ["profile"], queryFn: () => client.profile() });
  useProfileLanguage(user.profile.sub, profile.data?.language, client);
  const requestedProject = taskSearch.project ?? source?.projectId;
  const project =
    requestedProject || standalone
      ? projects.data?.find((item) => item.id === requestedProject)
      : (projects.data?.find((item) => !item.archived && item.id === projectId) ??
        projects.data?.find((item) => !item.archived));
  const archiveTarget = projects.data?.find((p) => p.id === archiveRequest?.id);
  const boards = useQuery({
    queryKey: ["boards", project?.id ?? ""],
    queryFn: () => client.boards(project!.id),
    enabled: !!project && section === "projects",
  });
  const requestedBoard = taskSearch.board ?? (source && !source.parentId ? source.boardId : undefined);
  const selectedBoard = requestedBoard
    ? boards.data?.find((item) => item.id === requestedBoard)
    : (boards.data?.find((item) => !item.archived && item.id === boardIds[project?.id ?? ""]) ??
      boards.data?.find((item) => !item.archived) ??
      boards.data?.[0]);
  const taskView = view === "board" || view === "list" || view === "calendar" || view === "gantt";
  const [createFor, setCreateFor] = useState<string>();
  const draftKey = (project?.id ?? "") + ":" + (selectedBoard?.id ?? "");
  const members = useQuery({
    queryKey: ["members", project?.id ?? ""],
    queryFn: () => client.members(project!.id),
    enabled: !!project && section === "projects",
  });
  const realtime = useRealtime(section === "projects" ? project?.id : undefined, user.expires_at);
  const activeMembers = members.isSuccess ? members.data.filter((m) => m.active) : [];
  const administrator =
    profile.isSuccess && (profile.data.globalRole === "admin" || profile.data.globalRole === "superuser");
  const go = (next: Section) => {
    void navigate({
      to: next === "invitations" ? "/invitations" : "/",
      search: next === "projects" || next === "invitations" ? {} : { section: next },
    });
    setMobileOpen(false);
  };
  const openProject = (id: string) => {
    void navigate({ to: "/", search: { project: id, view: "board" } });
    setMobileOpen(false);
  };
  useEffect(() => {
    if (project && taskSearch.project === project.id) setProjectId(project.id);
  }, [taskSearch.project, project?.id]);
  const goView = (next: View, board?: string) =>
    navigate({
      to: "/",
      search: {
        ...(project ? { project: project.id } : {}),
        ...(board || selectedBoard ? { board: board ?? selectedBoard!.id } : {}),
        view: next,
        ...(next === "documents" && taskSearch.page && view === "documents"
          ? { page: taskSearch.page, data: taskSearch.data, item: taskSearch.item }
          : {}),
      },
    });
  const selectBoard = (id: string) => {
    if (project) rememberBoard(project.id, id);
    void goView("board", id);
  };
  const openPage = (id: string, context?: WorkspaceSearch) =>
    void navigate({ to: "/", search: { ...context, page: id } });
  const openDocument: OpenDocument = (id, location = {}, replace = false, sourceProject) => {
    const scope = sourceProject === undefined ? (taskSearch.project ?? project?.id) : sourceProject;
    const context =
      view === "documents" && section === "projects" && scope
        ? { project: scope, view: "documents" as const }
        : {};
    void navigate({ to: "/", search: { ...context, page: id, ...location }, replace });
  };
  const leave = () => {
    if (documentPending.current) setLeavingSession(true);
    else void auth.signoutRedirect();
  };
  const openSearch = () => {
    searchOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearchOpen(true);
  };
  useEffect(() => {
    try {
      localStorage.setItem("polka.theme", theme);
    } catch {
      /* Theme remains usable if storage is unavailable. */
    }
    const previous = document.documentElement.style.colorScheme;
    document.documentElement.style.colorScheme = theme;
    return () => {
      document.documentElement.style.colorScheme = previous;
    };
  }, [theme]);
  useEffect(() => {
    if (!CSS.supports("selector(select:open)")) return;
    // Let the browser dismiss the picker before the surrounding dialog sees Escape.
    const dismissPicker = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector("select:open")) event.stopPropagation();
    };
    window.addEventListener("keydown", dismissPicker, true);
    return () => window.removeEventListener("keydown", dismissPicker, true);
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  const brand = (
    <Link
      to="/"
      search={{ section: "mywork" }}
      className="shell-brand"
      aria-label={tr("Полка — Моя работа")}
      onClick={() => setMobileOpen(false)}
    >
      <img className="shell-logo" src="/polka-logo.svg" alt="" draggable={false} />
      <b>{tr("Полка")}</b>
    </Link>
  );
  const navigation = (
    <>
      <Button className="shell-nav-search" variant="ghost" aria-label={tr("Поиск")} onClick={openSearch}>
        <Search size={16} />
        <span className="nav-text">{tr("Поиск")}</span>
        <kbd>{searchShortcut}</kbd>
      </Button>
      <nav aria-label={tr("Разделы")}>
        {(
          [
            "mywork",
            "favorites",
            "overview",
            "docs",
            ...(profile.data?.accountType === "internal" ? ["teams"] : []),
            ...(administrator ? ["admin"] : []),
          ] as Section[]
        ).map((id) => {
          const Icon = sectionIcons[id];
          return (
            <Button
              key={id}
              aria-label={labels[id]}
              variant="ghost"
              aria-current={section === id ? "page" : undefined}
              className={section === id ? "active" : ""}
              onClick={() => go(id)}
            >
              <Icon size={17} />
              <span className="nav-text">{labels[id]}</span>
            </Button>
          );
        })}
      </nav>
      <ProjectNavigation
        container={root}
        projects={projects.data}
        selectedId={section === "projects" ? project?.id : undefined}
        canCreate={profile.data?.accountType === "internal"}
        archiveOpen={section === "project-archive"}
        onProject={openProject}
        onArchive={() => go("project-archive")}
      />
      {section === "projects" &&
        project?.capabilities.includes("create") &&
        selectedBoard &&
        !selectedBoard.archived && (
          <Button
            className="shell-sidebar-create"
            aria-label={tr("Новая задача")}
            title={tr("Новая задача")}
            onClick={() => {
              setMobileOpen(false);
              if (view === "board") setCreateFor(selectedBoard.id);
              else
                void goView("board").then(() => {
                  if (new URLSearchParams(window.location.search).get("view") === "board")
                    setCreateFor(selectedBoard.id);
                });
            }}
          >
            <Plus size={16} />
            <span className="nav-text">{tr("Новая задача")}</span>
          </Button>
        )}
      <div className="shell-user">
        <button
          type="button"
          className="shell-own-profile"
          title={profile.data?.name ?? tr("Мой профиль")}
          aria-label={tr("Мой профиль")}
          aria-current={
            section === "profile" && (!taskSearch.person || taskSearch.person === profile.data?.id)
              ? "page"
              : undefined
          }
          onClick={() => go("profile")}
        >
          <span className="avatar" aria-hidden="true">
            {initials(profile.data?.name ?? "")}
          </span>
          <b className="nav-text">{profile.data?.name ?? tr("Профиль")}</b>
        </button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={tr("Приглашения")}
          title={tr("Приглашения")}
          aria-current={section === "invitations" ? "page" : undefined}
          onClick={() => go("invitations")}
        >
          <Mail size={17} />
        </Button>
        <Button variant="ghost" size="icon" aria-label={tr("Выйти")} title={tr("Выйти")} onClick={leave}>
          <LogOut size={17} />
        </Button>
      </div>
    </>
  );
  const showProject = section === "projects" && !!project;
  useEffect(() => {
    if (!detailProject) return;
    if (!showProject || project.id !== detailProject) {
      setDetailProject(undefined);
      return;
    }
    const dismiss = (event: Event) => {
      // Invitations and restore dialogs are portalled outside the header.
      if (
        event.target instanceof Element &&
        !projectBar.current?.contains(event.target) &&
        !event.target.closest('[role="dialog"]')
      ) {
        setDetailProject(undefined);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [detailProject, showProject, project?.id]);
  const HeadingIcon = showProject ? BriefcaseBusiness : sectionIcons[section];
  const heading = section === "projects" ? (project?.name ?? tr("Моя полка")) : labels[section];
  return (
    <div
      ref={root}
      className={`polka-shell workspace-shell ${theme === "dark" ? "dark" : ""} ${collapsed ? "shell-collapsed" : ""}`}
      style={{ "--sidebar-width": sidebar.width + "px" } as CSSProperties}
      data-theme={theme}
      data-testid="working-shell"
    >
      <TaskDraftAutosaves
        drafts={cardDrafts}
        setDrafts={setCardDrafts}
        projects={projects.data ?? []}
        openRef={taskId}
        onOpen={setTaskId}
      />
      <a className="shell-skip" href="#shell-content">
        {tr("К содержимому")}
      </a>
      <aside className="shell-sidebar" id="shell-sidebar">
        <div className="shell-sidebar-heading">
          {brand}
          <Button
            className="shell-collapse"
            variant="ghost"
            size="icon"
            aria-label={collapsed ? tr("Развернуть навигацию") : tr("Свернуть навигацию")}
            onClick={toggleCollapsed}
          >
            <PanelLeftClose size={16} />
          </Button>
        </div>
        {navigation}
        {!collapsed && <SidebarResize {...sidebar} />}
      </aside>
      <main className="shell-main">
        <header className="shell-topbar">
          <Button
            ref={mobileOpener}
            className="shell-mobile-menu"
            variant="ghost"
            size="icon"
            aria-label={tr("Открыть навигацию")}
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={18} />
          </Button>
          <div
            className="shell-heading"
            ref={projectBar}
            onKeyDown={(event) => {
              if (
                event.key === "Escape" &&
                showProject &&
                detailProject === project.id &&
                !event.defaultPrevented &&
                projectBar.current?.contains(event.target as Node)
              ) {
                setDetailProject(undefined);
                detailsOpener.current?.focus();
              }
            }}
          >
            {showProject && <MarkRecent me={user.profile.sub!} kind="project" id={project.id} />}
            <nav className="shell-title" aria-label={tr("Навигационная цепочка")}>
              <button
                className="shell-section-icon"
                aria-label={tr("Моя полка")}
                title={tr("Моя полка")}
                onClick={() => go("mywork")}
              >
                <HeadingIcon size={18} />
              </button>
              <h1 ref={projectHeading} tabIndex={-1} aria-current="page" title={heading}>
                {heading}
              </h1>
              {showProject && project.archived && <span className="pill">{tr("В архиве")}</span>}
              {showProject && (
                <button
                  ref={detailsOpener}
                  className="shell-project-details"
                  aria-label={tr("Сведения о проекте")}
                  aria-expanded={detailProject === project.id}
                  aria-controls="project-actions"
                  onClick={() => setDetailProject(detailProject === project.id ? undefined : project.id)}
                >
                  <ChevronDown size={16} />
                </button>
              )}
              <SavingIndicator />
            </nav>
            {showProject && (
              <div
                id="project-actions"
                className="shell-project-actions"
                data-expanded={detailProject === project.id}
              >
                <div className="shell-project-meta">
                  <strong>{heading}</strong>
                  <FavoriteButton key={project.id} me={user.profile.sub!} kind="project" id={project.id} />
                </div>
                <div className="shell-team">
                  {activeMembers.length > 0 && (
                    <>
                      <span className="shell-avatar-stack">
                        {activeMembers.slice(0, 4).map((m) => (
                          <PersonLink
                            key={m.userId}
                            id={m.userId}
                            name={m.name}
                            className="avatar"
                            online={realtime.userIds.includes(m.userId)}
                            onClick={() => setDetailProject(undefined)}
                          >
                            {initials(m.name)}
                          </PersonLink>
                        ))}
                      </span>
                      <Button
                        variant="ghost"
                        aria-label={tr("Открыть участников проекта")}
                        title={formatCount(activeMembers.length, "member")}
                        onClick={() => {
                          setDetailProject(undefined);
                          void goView("members");
                        }}
                        className="shell-members-preview"
                      >
                        <span className="shell-member-total">
                          {formatCount(activeMembers.length, "member")}
                        </span>
                        <span
                          className="shell-presence-count"
                          data-testid="project-presence"
                          title={
                            realtime.connection === "ready"
                              ? tr("Сейчас в проекте")
                              : tr("Повторное подключение; данные обновятся после восстановления связи")
                          }
                        >
                          {realtime.connection === "ready"
                            ? tr("{0} онлайн", realtime.total)
                            : tr("Нет связи")}
                        </span>
                      </Button>
                    </>
                  )}
                  {profile.data && (
                    <ProjectInvitations project={project} me={profile.data.id} container={root} />
                  )}
                  {project.archived && project.capabilities.includes("administer") && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={(event) => {
                        archiveOpener.current = event.currentTarget;
                        setArchiveRequest({ id: project.id, archived: false });
                      }}
                    >
                      {tr("Восстановить проект")}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
          <Button
            className="shell-search"
            variant="outline"
            aria-label={tr("Поиск по полке")}
            onClick={openSearch}
          >
            <Search size={16} />
            <span>{tr("Поиск по полке")}</span>
            <kbd>{searchShortcut}</kbd>
          </Button>
          <NotificationCenter
            me={user.profile.sub!}
            container={root}
            onOpen={setTaskId}
            projectId={section === "projects" ? project?.id : undefined}
          />
          <Button
            variant="ghost"
            size="icon"
            aria-label={tr("Сменить тему")}
            title={theme === "light" ? tr("Тёмная тема") : tr("Светлая тема")}
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
          >
            {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
          </Button>
        </header>
        <div
          className="shell-content"
          data-board-page={section === "projects" && !!project && view === "board"}
          id="shell-content"
          tabIndex={-1}
        >
          {profile.isError && (
            <State error retry={() => void profile.refetch()}>
              {tr("Не удалось загрузить профиль.")}
            </State>
          )}
          {(section === "projects" ||
            section === "project-archive" ||
            section === "overview" ||
            section === "profile") && (
            <>
              {projects.isPending && <State>{tr("Загружаем проекты…")}</State>}
              {projects.isError && (
                <State error retry={() => void projects.refetch()}>
                  {tr("Не удалось загрузить проекты.")}
                </State>
              )}
            </>
          )}
          {section === "overview" && projects.isSuccess && (
            <Suspense fallback={<State>{tr("Загружаем обзор…")}</State>}>
              <ProjectsOverview
                container={root}
                projects={projects.data}
                me={user.profile.sub!}
                canCreate={profile.data?.accountType === "internal"}
                onProject={openProject}
              />
            </Suspense>
          )}
          {section === "profile" && profile.isSuccess && projects.isSuccess && (
            <Suspense fallback={<State>{tr("Загружаем профиль…")}</State>}>
              <PersonPage
                key={taskSearch.person ?? profile.data.id}
                viewer={profile.data}
                person={taskSearch.person ?? profile.data.id}
                projects={projects.data}
              />
            </Suspense>
          )}
          {section === "teams" &&
            profile.isSuccess &&
            (profile.data.accountType === "internal" ? (
              <Suspense fallback={<State>{tr("Загружаем команды…")}</State>}>
                <Teams me={profile.data} />
              </Suspense>
            ) : (
              <State>{tr("Команды доступны сотрудникам организации.")}</State>
            ))}
          {section === "project-archive" && projects.isSuccess && <ProjectArchive projects={projects.data} />}
          {section === "projects" && (
            <>
              {projects.isSuccess && taskSearch.project && !project && (
                <div className="shell-state" role="alert">
                  <p>{tr("Проект по этой ссылке недоступен. Выберите другой проект.")}</p>
                  {projects.data
                    .filter((item) => !item.archived)
                    .map((item) => (
                      <Button key={item.id} variant="outline" onClick={() => openProject(item.id)}>
                        {item.name}
                      </Button>
                    ))}
                  <Button variant="ghost" onClick={() => go("mywork")}>
                    {tr("Моя работа")}
                  </Button>
                </div>
              )}
              {projects.isSuccess && awaitingSource && <State>{tr("Открываем карточку…")}</State>}
              {projects.isSuccess &&
                !taskSearch.project &&
                !standalone &&
                !project &&
                profile.data &&
                (profile.data.accountType === "internal" ? (
                  <EmptyShelf onCreated={openProject} hasArchive={projects.data.length > 0} />
                ) : (
                  <State>
                    {projects.data.length
                      ? tr("Активных проектов пока нет.")
                      : tr("Полка пока пуста. Проекты появятся после вступления.")}
                  </State>
                ))}
              {project && (
                <>
                  <nav className="shell-view-tabs" aria-label={tr("Представления проекта")}>
                    <BoardTab
                      project={project}
                      boards={boards.data ?? []}
                      selected={selectedBoard?.id ?? ""}
                      onSelect={selectBoard}
                      active={view === "board"}
                      onActivate={() => {
                        if (view !== "board") void goView("board");
                      }}
                    />
                    <Button
                      variant="ghost"
                      className={view === "list" ? "active" : ""}
                      aria-pressed={view === "list"}
                      onClick={() => void goView("list")}
                    >
                      <NotebookPen size={15} />
                      {tr("Список")}
                    </Button>
                    {secondaryViews.map(({ view: id, label, Icon }) => (
                      <Button
                        key={id}
                        variant="ghost"
                        className={`shell-secondary-view${view === id ? " active" : ""}`}
                        aria-pressed={view === id}
                        onClick={() => void goView(id)}
                      >
                        <Icon size={15} />
                        {label}
                      </Button>
                    ))}
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            className={`shell-more-views${secondaryView ? " active" : ""}`}
                            aria-label={
                              secondaryView ? tr("{0} · Ещё представления", secondaryView.label) : tr("Ещё")
                            }
                            title={secondaryView?.label ?? tr("Ещё представления")}
                          />
                        }
                      >
                        {secondaryView?.label ?? tr("Ещё")} <ChevronDown size={14} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" container={root} className="shell-more-views-menu">
                        <DropdownMenuRadioGroup value={view}>
                          {secondaryViews.map(({ view: id, label, Icon }) => (
                            <DropdownMenuRadioItem
                              key={id}
                              value={id}
                              closeOnClick
                              onClick={() => void goView(id)}
                            >
                              <Icon size={15} /> {label}
                            </DropdownMenuRadioItem>
                          ))}
                        </DropdownMenuRadioGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </nav>
                  {boards.isError && (
                    <State error retry={() => void boards.refetch()}>
                      {tr("Не удалось загрузить доски.")}
                    </State>
                  )}
                  {boards.isPending && <State>{tr("Загружаем доски…")}</State>}
                  {view === "documents" && (
                    <Suspense fallback={<State>{tr("Открываем документы…")}</State>}>
                      <PagesWorkspace
                        key={project.id}
                        initialProjectId={project.id}
                        me={user.profile.sub!}
                        projects={projects.data ?? []}
                        pageId={taskSearch.page}
                        dataLocation={taskSearch}
                        onSelect={openDocument}
                        onDocumentPending={onDocumentPending}
                        allowPersonal={profile.data?.accountType === "internal"}
                        credentialVersion={user.expires_at ?? 0}
                        container={root}
                        onOpenTask={setTaskId}
                      />
                    </Suspense>
                  )}
                  {view === "time" && (
                    <Suspense fallback={<State>{tr("Загружаем учёт времени…")}</State>}>
                      <ProjectTimeReport
                        key={project.id}
                        projectId={project.id}
                        me={user.profile.sub!}
                        onOpenTask={setTaskId}
                      />
                    </Suspense>
                  )}
                  {taskView && boards.isSuccess && !selectedBoard && (
                    <div className="shell-state" role="alert">
                      <p>{tr("Доска по этой ссылке недоступна. Выберите доску проекта.")}</p>
                      {boards.data
                        .filter((item) => !item.archived)
                        .map((item) => (
                          <Button key={item.id} variant="outline" onClick={() => selectBoard(item.id)}>
                            {item.name}
                          </Button>
                        ))}
                    </div>
                  )}
                  {taskView && selectedBoard && (
                    <div className="shell-task-host">
                      <TaskSurface
                        createRequested={view === "board" && createFor === selectedBoard.id}
                        onCreateOpened={() => setCreateFor(undefined)}
                        me={user.profile.sub!}
                        structureDrafts={structureDrafts}
                        setStructureDrafts={setStructureDrafts}
                        key={draftKey}
                        project={project}
                        boardId={selectedBoard.id}
                        focusTask={view === "board" ? taskSearch.focus : undefined}
                        clearFocus={() =>
                          void navigate({
                            to: "/",
                            replace: true,
                            search: ({ focus: _focus, ...rest }) => rest,
                          })
                        }
                        boards={boards.data ?? []}
                        onBoardSelect={selectBoard}
                        onArchiveProject={(opener) => {
                          archiveOpener.current = opener;
                          setArchiveRequest({ id: project.id, archived: true });
                        }}
                        draft={taskDrafts[draftKey] ?? { title: "" }}
                        onDraftChange={(update) =>
                          setTaskDrafts((current) => ({
                            ...current,
                            [draftKey]:
                              typeof update === "function"
                                ? update(current[draftKey] ?? { title: "" })
                                : update,
                          }))
                        }
                        view={view}
                        onOpen={(id) => setTaskId(id)}
                      />
                    </div>
                  )}
                  {view === "members" && profile.data && (
                    <Suspense fallback={<State>{tr("Загружаем участников…")}</State>}>
                      <Members
                        key={project.id}
                        project={project}
                        me={profile.data.id}
                        internal={profile.data.accountType === "internal"}
                        online={realtime.connection === "ready" ? realtime.userIds : null}
                        onLeft={() => {
                          setProjectId("");
                          go("projects");
                          requestAnimationFrame(() => projectHeading.current?.focus());
                        }}
                      />
                    </Suspense>
                  )}
                </>
              )}
            </>
          )}
          {section === "mywork" && (
            <MyWork
              me={user.profile.sub!}
              projects={projects.data ?? []}
              onOpen={setTaskId}
              onProject={openProject}
              onOpenProjects={() => go("overview")}
            />
          )}
          {section === "favorites" && (
            <PersonalShelf
              me={user.profile.sub!}
              onOpen={setTaskId}
              onProject={openProject}
              onPage={openPage}
            />
          )}
          {section === "invitations" && profile.data && (
            <MyInvitations profile={profile.data} onShelf={() => go("projects")} />
          )}
          {section === "admin" && administrator && profile.data && (
            <Suspense fallback={<State>{tr("Открываем администрирование…")}</State>}>
              <Administration profile={profile.data} />
            </Suspense>
          )}
          {section === "admin" && profile.isSuccess && !administrator && (
            <State>{tr("Доступ к администрированию ограничен.")}</State>
          )}
          {section === "docs" && profile.data && (
            <Suspense fallback={<State>{tr("Открываем документы…")}</State>}>
              <PagesWorkspace
                me={user.profile.sub!}
                projects={projects.data ?? []}
                pageId={taskSearch.page}
                dataLocation={taskSearch}
                onSelect={openDocument}
                onDocumentPending={onDocumentPending}
                allowPersonal={profile.data.accountType === "internal"}
                credentialVersion={user.expires_at ?? 0}
                container={root}
                onOpenTask={setTaskId}
              />
            </Suspense>
          )}
        </div>
      </main>
      {archiveRequest && archiveTarget && (
        <ProjectArchiveDialog
          project={archiveTarget}
          archived={archiveRequest.archived}
          opener={archiveOpener}
          container={root}
          onClose={() => setArchiveRequest(null)}
          onChanged={(updated) => {
            if (updated.archived) go("project-archive");
            else openProject(updated.id);
            requestAnimationFrame(() => projectHeading.current?.focus());
          }}
        />
      )}
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogContent
          container={root}
          finalFocus={mobileOpener}
          className="shell-navigation-dialog"
          closeLabel={tr("Закрыть навигацию")}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{tr("Навигация")}</DialogTitle>
            <DialogDescription>{tr("Разделы и проекты вашей полки")}</DialogDescription>
          </DialogHeader>
          {brand}
          {navigation}
        </DialogContent>
      </Dialog>
      {searchOpen !== null && (
        <Suspense fallback={null}>
          <SearchPalette
            open={searchOpen}
            onOpenChange={setSearchOpen}
            container={root}
            finalFocus={searchOpener}
            actorKey={user.profile.sub}
            onSelect={(item) => {
              if (item.kind === "project") openProject(item.id);
              else if (item.kind === "task")
                void navigate({
                  to: "/",
                  search: {
                    ...(item.projectId ? { project: item.projectId } : {}),
                    view: "board",
                    task: item.key ?? item.id,
                  },
                });
              else openPage(item.id);
            }}
          />
        </Suspense>
      )}
      <Dialog
        open={Boolean(taskId) && !awaitingSource}
        onOpenChange={(open) => {
          if (!open) setTaskId(null);
        }}
      >
        <DialogContent
          container={root}
          className="shell-task-dialog s02-task-dialog"
          overlayClassName="shell-task-overlay"
          closeLabel={tr("Закрыть задачу")}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{tr("Задача")}</DialogTitle>
            <DialogDescription>{project?.name}</DialogDescription>
          </DialogHeader>
          {taskId && !awaitingSource && (
            <Suspense fallback={<State>{tr("Открываем карточку…")}</State>}>
              <TaskCardPanel
                structureDrafts={structureDrafts}
                setStructureDrafts={setStructureDrafts}
                onDismiss={() => setTaskId(null)}
                onOpen={setTaskId}
                key={taskId}
                taskRef={taskId}
                validRef={validRef}
                query={task}
                projects={projects.data ?? []}
                me={user.profile.sub!}
                drafts={cardDrafts}
                onProject={setProjectId}
                onBoard={rememberBoard}
                setDrafts={setCardDrafts}
              />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={blocker.status === "blocked" || leavingSession}
        onOpenChange={(open) => {
          if (!open) {
            if (blocker.status === "blocked") blocker.reset();
            setLeavingSession(false);
          }
        }}
      >
        <DialogContent container={root} closeLabel={tr("Закрыть предупреждение")}>
          <DialogHeader>
            <DialogTitle>{tr("В документе есть несохранённые изменения")}</DialogTitle>
            <DialogDescription>
              {tr("Останьтесь в документе, чтобы дождаться сохранения или скачать текст из вкладки.")}
            </DialogDescription>
          </DialogHeader>
          <Button
            variant="outline"
            onClick={() => {
              if (blocker.status === "blocked") blocker.reset();
              setLeavingSession(false);
            }}
          >
            {tr("Остаться в документе")}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              if (blocker.status === "blocked") blocker.proceed();
              if (leavingSession) {
                setLeavingSession(false);
                void auth.signoutRedirect();
              }
            }}
          >
            {tr("Уйти без сохранения")}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
