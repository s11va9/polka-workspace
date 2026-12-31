import { currentLanguage, tr } from "@polka/ui/locale";
import { Fragment, useEffect, useRef, useState, type FormEvent, type DragEvent, type ReactNode } from "react";
import {
  Search,
  Plus,
  ChevronRight,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  Inbox,
  CheckCheck,
  Users,
  BookOpen,
  Star,
  LayoutGrid,
  List,
  CalendarDays,
  ChartNoAxesGantt,
  SlidersHorizontal,
  X,
  MessageSquare,
  Check,
  ArrowUpRight,
  ArrowDownWideNarrow,
  Link2,
  Flag,
  BriefcaseBusiness,
  FileText,
  CircleCheck,
  BarChart3,
  Settings2,
  Sun,
  Moon,
  CheckSquare2,
} from "lucide-react";
import {
  createDemoTasks,
  members,
  projects,
  columns as defaultColumns,
  priorities,
  shortDate,
  type ConceptTask,
  type Status,
  type Priority,
  type View,
  type Section,
} from "./demo-data.js";
import "@polka/ui/shadcn.css";
import "./target-interface.css";
import {
  ShadcnButton as Button,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@polka/ui/shadcn";
import { BoardManager } from "./board-manager.js";
import { createDemoBoards, boardNameError, tasksLabel } from "./board-model.js";

const viewItems: { id: View; label: string; icon: ReactNode }[] = [
  {
    id: "board",
    get label() {
      return tr("Доска");
    },
    icon: <LayoutGrid />,
  },
  {
    id: "list",
    get label() {
      return tr("Список");
    },
    icon: <List />,
  },
  {
    id: "calendar",
    get label() {
      return tr("Календарь");
    },
    icon: <CalendarDays />,
  },
  {
    id: "timeline",
    get label() {
      return tr("Таймлайн");
    },
    icon: <ChartNoAxesGantt />,
  },
  {
    id: "docs",
    get label() {
      return tr("Документы");
    },
    icon: <BookOpen />,
  },
  {
    id: "overview",
    get label() {
      return tr("Обзор");
    },
    icon: <BarChart3 />,
  },
];
function Avatar({ id, small = false }: { id: string; small?: boolean }) {
  const member = members.find((m) => m.id === id);
  return (
    <span
      title={member?.name ?? tr("Не назначен")}
      className={`pc-avatar ${member?.color ?? "sand"} ${small ? "small" : ""}`}
    >
      {member?.initials ?? "—"}
    </span>
  );
}
function AvatarGroup() {
  return (
    <span className="pc-avatar-group">
      {members.map((m) => (
        <Avatar key={m.id} id={m.id} small />
      ))}
    </span>
  );
}
function IconButton({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`pc-icon-button ${active ? "active" : ""}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
// Subtask numbers are not shown: in the mock-up they are not tasks, so a PLK-* number would promise
// a link and a search hit that do not exist (review r3 P2-6) until subtasks become tasks (F-010).
function SubtaskList({ task }: { task: ConceptTask }) {
  return (
    <ul
      className="pc-subtask-list"
      id={`subtasks-${task.id}`}
      aria-label={tr("Список подзадач: {0}", task.title)}
    >
      {(task.subtasks ?? []).map((child) => (
        <li key={child.id}>
          {child.done ? (
            <CircleCheck size={16} aria-label={tr("Завершена")} />
          ) : (
            <CheckSquare2 size={16} aria-label={tr("Не завершена")} />
          )}
          <span>{child.title}</span>
        </li>
      ))}
    </ul>
  );
}
function ChecklistSummary({
  task,
  expanded,
  onToggle,
  context,
}: {
  task: ConceptTask;
  expanded: boolean;
  onToggle: () => void;
  context: "board" | "list";
}) {
  return (
    <button
      type="button"
      className="pc-checklist-summary"
      aria-label={tr("Чек-лист: {0}", task.title)}
      aria-expanded={expanded}
      aria-controls={expanded ? `checklist-${context}-${task.id}` : undefined}
      onClick={onToggle}
      title={expanded ? tr("Свернуть чек-лист") : tr("Раскрыть чек-лист")}
    >
      <Check size={13} />
      {task.checklist.filter((item) => item.done).length}/{task.checklist.length}
    </button>
  );
}
function ChecklistItems({
  task,
  context,
  onChange,
}: {
  task: ConceptTask;
  context: "board" | "list" | "drawer";
  onChange: (itemId: string) => void;
}) {
  return (
    <div
      id={`checklist-${context}-${task.id}`}
      className={`pc-checklist pc-checklist-items pc-checklist-${context}`}
    >
      <ul aria-label={tr("Пункты чек-листа: {0}", task.title)}>
        {task.checklist.map((item) => (
          <li key={item.id}>
            <label className={item.done ? "checked" : ""}>
              <input type="checkbox" checked={item.done} onChange={() => onChange(item.id)} />
              <span>{item.text}</span>
            </label>
          </li>
        ))}
      </ul>
      {!task.checklist.length && <p className="pc-checklist-empty">{tr("В чек-листе пока нет пунктов.")}</p>}
    </div>
  );
}
function TaskCard({
  task,
  selected,
  onOpen,
  onDrag,
  expanded,
  onToggle,
  onMention,
  onChecklistChange,
}: {
  task: ConceptTask;
  selected: boolean;
  onOpen: () => void;
  onDrag: (event: DragEvent) => void;
  expanded: boolean;
  onToggle: () => void;
  onMention: () => void;
  onChecklistChange: (itemId: string) => void;
}) {
  return (
    <article
      className={`pc-task-card ${selected ? "selected" : ""} ${task.status === "done" ? "completed" : ""}`}
      data-testid="concept-card"
      data-task-id={task.id}
    >
      <div className="pc-card-top">
        <button
          type="button"
          className="pc-card-person"
          aria-label={tr(
            "Упомянуть {0} в задаче: {1}",
            members.find((m) => m.id === task.assignee)?.name ?? tr("участника"),
            task.title,
          )}
          title={tr("Упомянуть в обсуждении")}
          onClick={onMention}
        >
          <Avatar id={task.assignee} small />
        </button>
      </div>
      <button
        type="button"
        className="pc-card-open"
        onClick={onOpen}
        draggable
        onDragStart={onDrag}
        aria-label={tr("Открыть задачу: {0}", task.title)}
      >
        <span className="pc-card-title">
          {task.status === "done" && <CircleCheck size={14} />} {task.title}
        </span>
        <span className="pc-tags">
          <span
            className={`pc-tag ${task.label === tr("Дизайн") ? "purple" : task.label === tr("Разработка") ? "blue" : "sand"}`}
          >
            {task.label}
          </span>
          <span className={`pc-tag priority-${task.priority}`}>{priorities[task.priority]}</span>
        </span>
      </button>
      <div className="pc-card-meta">
        <span className="pc-card-date">
          <CalendarDays size={14} />
          {shortDate(task.due)}
        </span>
        <ChecklistSummary task={task} expanded={expanded} onToggle={onToggle} context="board" />
      </div>
      {expanded && <ChecklistItems task={task} context="board" onChange={onChecklistChange} />}
    </article>
  );
}
export default function TargetInterface() {
  const initialTaskId = new URLSearchParams(location.search).get("task");
  const [tasks, setTasks] = useState(createDemoTasks);
  const [boards, setBoards] = useState(createDemoBoards);
  const [activeBoardIds, setActiveBoardIds] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const boardDialogOpen = useRef(false);
  const boardMenuOpen = useRef(false);
  const boardTabRef = useRef<HTMLButtonElement>(null);
  const [boardManagementOpen, setBoardManagementOpen] = useState(false);
  // An inbox entry about a task on an archived board (review r3 P2-3).
  const [archivedNotice, setArchivedNotice] = useState<string | null>(null);
  const [boardColumns, setBoardColumns] = useState<Record<string, typeof defaultColumns>>({});
  const [expandedChecklists, setExpandedChecklists] = useState<Set<string>>(() => new Set());
  const [columnTitle, setColumnTitle] = useState("");
  const [columnError, setColumnError] = useState("");
  const columnDialog = useRef<HTMLDialogElement>(null);
  const [projectId, setProjectId] = useState(
    () => createDemoTasks().find((t) => t.id === initialTaskId)?.project ?? "product",
  );
  const [section, setSection] = useState<Section>("projects");
  const [view, setView] = useState<View>("board");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialTaskId && createDemoTasks().some((t) => t.id === initialTaskId) ? initialTaskId : null,
  );
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [priority, setPriority] = useState("all");
  const [sortByDate, setSortByDate] = useState(false);
  const [statusScope, setStatusScope] = useState("all");
  const [labelFilter, setLabelFilter] = useState("all");
  const [dueFilter, setDueFilter] = useState("all");
  const [savedFilters, setSavedFilters] = useState<
    {
      id: string;
      scope: string;
      name: string;
      assignee: string;
      priority: string;
      status: string;
      label: string;
      due: string;
      query: string;
      sort: boolean;
    }[]
  >([]);
  const [filterName, setFilterName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchKind, setSearchKind] = useState("all");
  const searchDialog = useRef<HTMLDialogElement>(null);
  const commentRef = useRef<HTMLTextAreaElement>(null);
  const [mentionTarget, setMentionTarget] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [theme, setTheme] = useState("light");
  const [density, setDensity] = useState("compact");
  const [favorites, setFavorites] = useState<string[]>(["product", "design"]);
  const [toast, setToast] = useState("");
  const [dragColumn, setDragColumn] = useState<Status | null>(null);
  const [createStatus, setCreateStatus] = useState<Status>("idea");
  const [newTitle, setNewTitle] = useState("");
  const [newAssignee, setNewAssignee] = useState("alina");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [detailTab, setDetailTab] = useState<"discussion" | "context">("discussion");
  const [document, setDocument] = useState("strategy");
  const [docDrafts, setDocDrafts] = useState<Record<string, string>>({
    strategy: tr(
      "Сделать работу понятнее. Собрать задачи, обсуждения и знания в одном пространстве, где каждый знает свой следующий шаг.",
    ),
    start: tr(
      "Выберите свою полку, найдите задачи и познакомьтесь с командой. Сохраняйте важные договорённости рядом с работой.",
    ),
  });
  const docText = docDrafts[document] ?? "";
  const setDocText = (value: string) => setDocDrafts((current) => ({ ...current, [document]: value }));
  const searchRef = useRef<HTMLInputElement>(null);
  const createDialog = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const selected = tasks.find((t) => t.id === selectedId);
  const comment = selectedId ? (commentDrafts[selectedId] ?? "") : "";
  const setComment = (value: string) => {
    if (selectedId) setCommentDrafts((current) => ({ ...current, [selectedId]: value }));
  };
  const projectBoards = boards.filter((b) => b.project === projectId);
  const activeBoard =
    projectBoards.find((b) => b.id === activeBoardIds[projectId] && !b.archived) ??
    projectBoards.find((b) => !b.archived)!;
  // Every board has its own columns (F-095): a task's status is always one of its own board's columns.
  const columnsOf = (board: string) => boardColumns[board] ?? defaultColumns;
  const baseColumns = columnsOf(activeBoard.id);
  // Aggregate views (my work, favourites) show the shared base columns plus each active board's own
  // columns, labelled with that board, so a column can never be mistaken for another board's.
  const columns =
    section === "my" || section === "favorites"
      ? [
          ...defaultColumns,
          ...boards
            .filter((board) => !board.archived)
            .flatMap((board) =>
              columnsOf(board.id)
                .filter((c) => !defaultColumns.some((d) => d.id === c.id))
                .map((c) => ({ ...c, name: `${c.name} · ${board.name}` })),
            ),
        ]
      : baseColumns;
  const toggleChecklist = (id: string) =>
    setExpandedChecklists((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const submitColumn = (event: FormEvent) => {
    event.preventDefault();
    const name = columnTitle.trim();
    if (!name) return;
    if (
      baseColumns.some(
        (c) => c.name.toLocaleLowerCase(currentLanguage()) === name.toLocaleLowerCase(currentLanguage()),
      )
    ) {
      setColumnError(tr("Колонка с таким названием уже есть"));
      return;
    }
    setBoardColumns((current) => ({
      ...current,
      [activeBoard.id]: [
        ...baseColumns,
        {
          id: `custom-${crypto.randomUUID()}`,
          name,
          color: "sand",
          hint: tr("Ваша очередь"),
        },
      ],
    }));
    setColumnTitle("");
    setColumnError("");
    columnDialog.current?.close();
    setToast(tr("Колонка добавлена в макет · данные временные"));
  };
  const project = projects.find((p) => p.id === projectId) ?? projects[0]!;
  const activeTasks = tasks.filter((t) => !boards.find((b) => b.id === t.board)?.archived);
  const myTasks = activeTasks.filter((t) => t.assignee === "alina" && t.status !== "done");
  const scopeTasks = activeTasks
    .filter((t) =>
      section === "my"
        ? t.assignee === "alina"
        : section === "favorites"
          ? favorites.includes(t.project)
          : t.project === projectId && t.board === activeBoard.id,
    )
    .filter((t) => !boards.find((b) => b.id === t.board)?.archived);
  const filtered = scopeTasks
    .filter(
      (t) =>
        (assignee === "all" || t.assignee === assignee) &&
        (priority === "all" || t.priority === priority) &&
        (statusScope === "all" || (statusScope === "done" ? t.status === "done" : t.status !== "done")) &&
        (labelFilter === "all" || t.label === labelFilter) &&
        (dueFilter === "all" ||
          (dueFilter === "overdue" ? t.due < "2026-10-08" && t.status !== "done" : t.due === "2026-10-08")) &&
        `${t.title} ${t.id} ${t.label}`
          .toLocaleLowerCase(currentLanguage())
          .includes(query.toLocaleLowerCase(currentLanguage())),
    )
    .sort((a, b) => (sortByDate ? a.due.localeCompare(b.due) : 0));
  const activeFilters =
    assignee !== "all" ||
    priority !== "all" ||
    query !== "" ||
    statusScope !== "all" ||
    labelFilter !== "all" ||
    dueFilter !== "all" ||
    sortByDate;
  const filterScope = section === "projects" ? activeBoard.id : section;
  const resetFilters = () => {
    setAssignee("all");
    setPriority("all");
    setQuery("");
    setStatusScope("all");
    setLabelFilter("all");
    setDueFilter("all");
    setSortByDate(false);
  };
  const openSearch = () => {
    searchDialog.current?.showModal();
    searchRef.current?.focus();
  };
  const normalizedSearch = searchQuery.trim().toLocaleLowerCase(currentLanguage());
  const foundTasks = activeTasks.filter((t) =>
    `${t.title} ${t.id} ${t.label}`.toLocaleLowerCase(currentLanguage()).includes(normalizedSearch),
  );
  const foundPeople = members.filter((m) =>
    m.name.toLocaleLowerCase(currentLanguage()).includes(normalizedSearch),
  );
  const foundDocs = [
    { id: "strategy", title: tr("Стратегия продукта") },
    { id: "start", title: tr("Старт команды") },
  ].filter((d) =>
    `${d.title} ${docDrafts[d.id]}`.toLocaleLowerCase(currentLanguage()).includes(normalizedSearch),
  );
  const mention = (task: ConceptTask) => {
    openerRef.current = window.document.activeElement as HTMLElement;
    setSelectedId(task.id);
    setCommentDrafts((current) => ({
      ...current,
      [task.id]: `${current[task.id] ?? ""}${current[task.id] ? " " : ""}@${members.find((m) => m.id === task.assignee)?.name ?? tr("участник")} `,
    }));
    setMentionTarget(task.id);
  };
  useEffect(() => {
    if (mentionTarget && selectedId === mentionTarget) {
      commentRef.current?.focus();
      setMentionTarget(null);
    }
  }, [mentionTarget, selectedId]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchDialog.current?.showModal();
        searchRef.current?.focus();
      }
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !boardMenuOpen.current &&
        !createDialog.current?.open &&
        !columnDialog.current?.open &&
        !searchDialog.current?.open &&
        !boardDialogOpen.current
      ) {
        setSelectedId(null);
        openerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  // Draft text belongs to the selected task. Switching cannot submit it to another task.
  useEffect(() => {
    setDetailTab("discussion");
  }, [selectedId]);

  const updateTask = (id: string, update: Partial<ConceptTask>) => {
    setTasks((current) => current.map((t) => (t.id === id ? { ...t, ...update } : t)));
    setToast(tr("Изменено в макете · без отправки на сервер"));
  };
  const toggleChecklistItem = (taskId: string, itemId: string) => {
    setTasks((current) =>
      current.map((task) =>
        task.id === taskId
          ? {
              ...task,
              checklist: task.checklist.map((item) =>
                item.id === itemId ? { ...item, done: !item.done } : item,
              ),
            }
          : task,
      ),
    );
  };
  const openTask = (id: string) => {
    openerRef.current = searchDialog.current?.open
      ? window.document.querySelector<HTMLButtonElement>(".pc-search")
      : (window.document.activeElement as HTMLElement);
    const task = tasks.find((t) => t.id === id);
    if (task) setActiveBoardIds((current) => ({ ...current, [task.project]: task.board }));
    setSelectedId(id);
  };
  const closeTask = () => {
    setSelectedId(null);
    openerRef.current?.focus();
  };
  const openCreate = (status: Status = "idea") => {
    setCreateStatus(status);
    createDialog.current?.showModal();
  };
  const chooseProject = (id: string) => {
    setProjectId(id);
    setMobileMenu(false);
    setSection("projects");
    setView("board");
    setSelectedId(null);
    resetFilters();
  };
  const chooseSection = (next: Section) => {
    setSection(next);
    setView("board");
    setMobileMenu(false);
    setSelectedId(null);
    resetFilters();
  };
  const chooseBoard = (id: string) => {
    if (!boards.some((b) => b.id === id && b.project === projectId && !b.archived)) return;
    setActiveBoardIds((current) => ({ ...current, [projectId]: id }));
    setSelectedId(null);
    resetFilters();
  };
  const createBoard = (name: string) => {
    const error = boardNameError(boards, projectId, name);
    if (error) return error;
    const id = `board-${crypto.randomUUID()}`;
    setBoards((current) => [...current, { id, project: projectId, name: name.trim(), archived: false }]);
    setActiveBoardIds((current) => ({ ...current, [projectId]: id }));
    setSelectedId(null);
    resetFilters();
    return "";
  };
  const renameBoard = (id: string, name: string) => {
    if (!projectBoards.some((b) => b.id === id)) return tr("Доска не принадлежит проекту");
    const error = boardNameError(boards, projectId, name, id);
    if (error) return error;
    setBoards((current) => current.map((b) => (b.id === id ? { ...b, name: name.trim() } : b)));
    return "";
  };
  const archiveBoard = (id: string) => {
    const remaining = projectBoards.filter((b) => !b.archived && b.id !== id);
    if (!projectBoards.some((b) => b.id === id && !b.archived)) return tr("Доска недоступна");
    if (!remaining.length) return tr("В проекте нужна хотя бы одна активная доска");
    setBoards((current) => current.map((b) => (b.id === id ? { ...b, archived: true } : b)));
    if (activeBoard.id === id) chooseBoard(remaining[0]!.id);
    return "";
  };
  const moveBoard = (id: string, direction: number) => {
    const active = projectBoards.filter((b) => !b.archived);
    const index = active.findIndex((b) => b.id === id);
    const neighbour = active[index + direction];
    if (index < 0 || !neighbour) return;
    setBoards((current) => {
      const next = [...current];
      const from = next.findIndex((b) => b.id === id);
      const to = next.findIndex((b) => b.id === neighbour.id);
      [next[from], next[to]] = [next[to]!, next[from]!];
      return next;
    });
  };
  const submitTask = (event: FormEvent) => {
    event.preventDefault();
    if (!newTitle.trim()) return;
    const id = `DEMO-${crypto.randomUUID()}`;
    const task: ConceptTask = {
      id,
      title: newTitle.trim(),
      project: projectId,
      board: activeBoard.id,
      status: createStatus,
      priority: "medium",
      label: tr("Продукт"),
      assignee: newAssignee,
      due: "2026-10-12",
      description: "",
      checklist: [],
      comments: [],
      files: 0,
    };
    setTasks((current) => [...current, task]);
    setSelectedId(id);
    setNewTitle("");
    createDialog.current?.close();
    setView("board");
    if (section !== "projects" && section !== "my") setSection("projects");
    if (section === "my" && newAssignee !== "alina") setSection("projects");
    resetFilters();
    setToast(tr("Задача добавлена в макет · данные временные"));
  };
  const dropTask = (event: DragEvent, status: Status) => {
    event.preventDefault();
    setDragColumn(null);
    const id = event.dataTransfer.getData("application/x-polka-concept-task");
    const task = tasks.find((t) => t.id === id && (section !== "projects" || t.board === activeBoard.id));
    if (!task) return;
    if (!columnsOf(task.board).some((c) => c.id === status)) {
      setToast(tr("Эта колонка принадлежит другой доске"));
      return;
    }
    updateTask(id, { status });
  };
  const share = async () => {
    const url = new URL(location.href);
    if (selected?.id.startsWith("DEMO-")) {
      setToast(tr("Эта задача временная. Для неё нет постоянной ссылки."));
      return;
    }
    if (selected) url.searchParams.set("task", selected.id);
    else url.search = "";
    try {
      await navigator.clipboard.writeText(url.toString());
      setToast(tr("Ссылка на демонстрационный экран скопирована"));
    } catch {
      setToast(tr("Браузер не разрешил копирование. Ссылку можно взять из адресной строки."));
    }
  };
  const showDocument = (id: string) => {
    setDocument(id);
    setMobileMenu(false);
    setSection("projects");
    setView("docs");
    setSelectedId(null);
  };

  return (
    <div
      className="polka-concept"
      data-theme={theme}
      data-density={density}
      data-collapsed={collapsed}
      data-mobile-menu={mobileMenu}
      ref={rootRef}
    >
      <aside className="pc-sidebar" aria-label={tr("Рабочее пространство")}>
        <div className="pc-brand-row">
          <a href="/concept" className="pc-brand" aria-label={tr("ПОЛКА — макет")}>
            <img src="/polka-logo.svg" alt="" /> <span>{tr("Полка")}</span>
          </a>
          <span className="pc-desktop-toggle">
            {" "}
            <IconButton
              label={collapsed ? tr("Развернуть навигацию") : tr("Свернуть навигацию")}
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </IconButton>
          </span>
          <span className="pc-mobile-toggle">
            <IconButton
              label={mobileMenu ? tr("Закрыть навигацию") : tr("Открыть навигацию")}
              onClick={() => setMobileMenu(!mobileMenu)}
            >
              {mobileMenu ? <X /> : <PanelLeftOpen />}
            </IconButton>
          </span>
        </div>
        <nav className="pc-rail" aria-label={tr("Свёрнутая навигация")}>
          <IconButton label={tr("Поиск задач, документов и людей в меню")} onClick={openSearch}>
            <Search />
          </IconButton>
          <IconButton
            label={tr("Моя работа в меню")}
            active={section === "my"}
            onClick={() => chooseSection("my")}
          >
            <CheckCheck />
          </IconButton>
          <IconButton
            label={tr("Избранное в меню")}
            active={section === "favorites"}
            onClick={() => chooseSection("favorites")}
          >
            <Star />
          </IconButton>
          {projects.map((p) => (
            <IconButton
              key={p.id}
              label={tr("Проект {0} в меню", p.name)}
              active={p.id === projectId && section === "projects"}
              onClick={() => chooseProject(p.id)}
            >
              <BriefcaseBusiness />
            </IconButton>
          ))}
        </nav>
        <div className="pc-sidebar-content">
          <nav className="pc-main-nav" aria-label={tr("Разделы макета")}>
            <button type="button" className="pc-sidebar-search" onClick={openSearch}>
              <Search />
              {tr("Поиск")}
              <span className="pc-shortcut">⌘ K</span>
            </button>
            <button
              type="button"
              className={section === "my" ? "is-active" : ""}
              aria-current={section === "my" ? "page" : undefined}
              onClick={() => chooseSection("my")}
            >
              <CheckCheck />
              {tr("Моя работа")}
              <span className="pc-nav-count">{myTasks.length}</span>
            </button>
            <button
              type="button"
              className={section === "inbox" ? "is-active" : ""}
              aria-current={section === "inbox" ? "page" : undefined}
              onClick={() => chooseSection("inbox")}
            >
              <Inbox />
              {tr("Входящие")}
              <span className="pc-unread">3</span>
            </button>
            <button
              type="button"
              className={section === "favorites" ? "is-active" : ""}
              aria-current={section === "favorites" ? "page" : undefined}
              onClick={() => chooseSection("favorites")}
            >
              <Star />
              {tr("Избранное")}
              <span className="pc-nav-count">{favorites.length}</span>
            </button>
          </nav>
          <div className="pc-nav-heading">
            {tr("ПРОЕКТЫ")}
            <span>{projects.length}</span>
          </div>
          <nav className="pc-project-nav" aria-label={tr("Проекты")}>
            {projects.map((p) => (
              <button
                type="button"
                key={p.id}
                className={p.id === projectId && section === "projects" ? "is-active" : ""}
                aria-current={p.id === projectId && section === "projects" ? "page" : undefined}
                onClick={() => chooseProject(p.id)}
              >
                <span className={`pc-project-icon ${p.color}`}>
                  <BriefcaseBusiness size={13} />
                </span>
                {p.name}
                <span className="pc-nav-count">
                  {activeTasks.filter((t) => t.project === p.id && t.status !== "done").length}
                </span>
              </button>
            ))}
          </nav>
          <nav className="pc-main-nav pc-secondary-nav" aria-label={tr("Знания и участники")}>
            {" "}
            <button
              type="button"
              className={view === "docs" && section === "projects" ? "is-active" : ""}
              onClick={() => showDocument("strategy")}
            >
              <BookOpen />
              {tr("База знаний")}
            </button>
            <button
              type="button"
              className={section === "team" ? "is-active" : ""}
              aria-current={section === "team" ? "page" : undefined}
              onClick={() => chooseSection("team")}
            >
              <Users />
              {tr("Команда")}
            </button>
          </nav>
          <div className="pc-sidebar-bottom">
            <button
              type="button"
              className="pc-new-task"
              aria-label={tr("Новая задача")}
              onClick={() => openCreate()}
            >
              <Plus size={17} />
              {tr("Новая задача")}
            </button>
            <span
              className="pc-demo-note"
              title={tr("Демонстрационные данные. Изменения сохраняются до перезагрузки.")}
            >
              {tr("Макет · временные данные")}{" "}
              <a href="/" aria-label={tr("Открыть технический стенд")}>
                ↗
              </a>
            </span>
          </div>
          <div className="pc-user">
            <Avatar id="alina" />
            <span>
              {tr("Алина Морозова")}
              <small>{tr("Демонстрационный профиль")}</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="pc-app">
        <header className="pc-topbar">
          <span className="pc-breadcrumb">
            <span>{tr("Моя полка")}</span>
            <ChevronRight size={12} />
            <b>
              {section === "projects"
                ? project.name
                : section === "my"
                  ? tr("Моя работа")
                  : section === "inbox"
                    ? tr("Входящие")
                    : section === "favorites"
                      ? tr("Избранное")
                      : tr("Команда")}
            </b>
          </span>
          <button
            type="button"
            className="pc-search"
            onClick={openSearch}
            aria-label={tr("Поиск задач, документов и людей")}
          >
            <Search size={17} />
            <span>{tr("Поиск задач, документов, людей…")}</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="pc-top-actions">
            <IconButton label={tr("Открыть входящие")} onClick={() => chooseSection("inbox")}>
              <span className="pc-notification-dot" />
              <Inbox />
            </IconButton>
            <details className="pc-settings">
              <summary aria-label={tr("Настройки внешнего вида")} title={tr("Настройки внешнего вида")}>
                <Settings2 size={17} />
              </summary>
              <div className="pc-settings-menu">
                <b>{tr("Внешний вид")}</b>
                <button type="button" onClick={() => setTheme(theme === "light" ? "dark" : "light")}>
                  {theme === "light" ? <Moon size={15} /> : <Sun size={15} />}{" "}
                  {theme === "light" ? tr("Тёмная тема") : tr("Светлая тема")}
                </button>
                <button
                  type="button"
                  onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")}
                >
                  <SlidersHorizontal size={15} />
                  {density === "compact" ? tr("Свободная плотность") : tr("Компактная плотность")}
                </button>
              </div>
            </details>
            <Avatar id="alina" small />
          </div>
        </header>
        <main className="pc-workarea">
          <div className="pc-project-header">
            <div>
              <div className="pc-project-title">
                <span className={`pc-title-icon ${project.color}`}>
                  <BriefcaseBusiness size={20} />
                </span>
                <h1>
                  {section === "projects"
                    ? project.name
                    : section === "my"
                      ? tr("Моя работа")
                      : section === "inbox"
                        ? tr("Входящие")
                        : section === "favorites"
                          ? tr("Избранное")
                          : tr("Команда")}
                </h1>
                {section === "projects" && (
                  <IconButton
                    label={
                      favorites.includes(projectId)
                        ? tr("Убрать проект из избранного")
                        : tr("Добавить проект в избранное")
                    }
                    active={favorites.includes(projectId)}
                    onClick={() =>
                      setFavorites((current) =>
                        current.includes(projectId)
                          ? current.filter((id) => id !== projectId)
                          : [...current, projectId],
                      )
                    }
                  >
                    <Star size={17} fill={favorites.includes(projectId) ? "currentColor" : "none"} />
                  </IconButton>
                )}
              </div>
            </div>
            <div className="pc-project-actions">
              <button
                type="button"
                className="pc-team-button"
                aria-label={tr("Участники команды")}
                onClick={() => chooseSection("team")}
              >
                <AvatarGroup />
                <span>{tr("4 участника")}</span>
              </button>
              <Button type="button" className="pc-primary pc-header-create" onClick={() => openCreate()}>
                <Plus size={17} />
                {tr("Создать задачу")}
              </Button>
            </div>
          </div>
          {(section === "projects" || section === "my" || section === "favorites") && (
            <>
              <nav className="pc-view-tabs" aria-label={tr("Вид проекта")}>
                {viewItems.map((item) =>
                  item.id === "board" && section === "projects" ? (
                    <DropdownMenu
                      key={item.id}
                      modal={false}
                      onOpenChange={(open) => {
                        boardMenuOpen.current = open;
                      }}
                    >
                      <DropdownMenuTrigger
                        openOnHover
                        delay={120}
                        closeDelay={180}
                        render={
                          <button
                            ref={boardTabRef}
                            type="button"
                            className={view === "board" ? "is-active" : ""}
                          />
                        }
                        data-testid="concept-board-tab"
                        data-board-id={activeBoard.id}
                        onClick={() => setView("board")}
                      >
                        {item.icon}
                        <span>
                          {tr("Доска -")} {activeBoard.name}
                        </span>
                        <ChevronDown size={13} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        container={rootRef}
                        className="pc-board-menu"
                        aria-label={tr("Доски проекта")}
                        finalFocus={() => (boardDialogOpen.current ? false : boardTabRef.current)}
                      >
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{tr("Доски проекта")}</DropdownMenuLabel>
                          <DropdownMenuRadioGroup
                            value={activeBoard.id}
                            onValueChange={(id) => {
                              chooseBoard(id);
                              setView("board");
                            }}
                          >
                            {projectBoards
                              .filter((board) => !board.archived)
                              .map((board) => (
                                <DropdownMenuRadioItem
                                  key={board.id}
                                  value={board.id}
                                  aria-label={board.name}
                                  closeOnClick
                                >
                                  <LayoutGrid size={14} />
                                  <span>{board.name}</span>
                                  <small>{tasks.filter((task) => task.board === board.id).length}</small>
                                </DropdownMenuRadioItem>
                              ))}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => {
                            boardDialogOpen.current = true;
                            setBoardManagementOpen(true);
                          }}
                        >
                          <Settings2 size={14} />
                          {tr("Управление досками")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <button
                      type="button"
                      key={item.id}
                      className={view === item.id ? "is-active" : ""}
                      aria-pressed={view === item.id}
                      onClick={() => {
                        setView(item.id);
                        if (item.id === "docs" || item.id === "overview") setSelectedId(null);
                      }}
                    >
                      {item.icon}
                      {item.label}
                    </button>
                  ),
                )}
              </nav>
              {section === "projects" && (
                <BoardManager
                  key={projectId}
                  open={boardManagementOpen}
                  returnFocus={boardTabRef}
                  project={project.name}
                  boards={projectBoards}
                  tasks={tasks}
                  activeId={activeBoard.id}
                  container={rootRef}
                  onChoose={chooseBoard}
                  onCreate={createBoard}
                  onRename={renameBoard}
                  onArchive={archiveBoard}
                  onRestore={(id) =>
                    setBoards((current) => current.map((b) => (b.id === id ? { ...b, archived: false } : b)))
                  }
                  onMove={moveBoard}
                  onOpenChange={(open) => {
                    boardDialogOpen.current = open;
                    setBoardManagementOpen(open);
                  }}
                />
              )}
              {view !== "docs" && view !== "overview" && (
                <div className="pc-toolbar">
                  <span className="pc-view-scope">
                    {filtered.length} {tr("из")} {scopeTasks.length} {tr("задач")}
                  </span>
                  <label className="pc-filter">
                    <CheckCheck size={14} />
                    <select
                      aria-label={tr("Фильтр по состоянию")}
                      value={statusScope}
                      onChange={(e) => setStatusScope(e.target.value)}
                    >
                      <option value="all">{tr("Все задачи")}</option>
                      <option value="active">{tr("Активные")}</option>
                      <option value="done">{tr("Завершённые")}</option>
                    </select>
                  </label>
                  <label className="pc-filter">
                    <Users size={13} />
                    <select
                      aria-label={tr("Фильтр по исполнителю")}
                      value={assignee}
                      onChange={(e) => setAssignee(e.target.value)}
                    >
                      <option value="all">{tr("Исполнитель")}</option>
                      {members.map((m) => (
                        <option value={m.id} key={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pc-filter">
                    <Flag size={13} />
                    <select
                      aria-label={tr("Фильтр по приоритету")}
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    >
                      <option value="all">{tr("Приоритет")}</option>
                      {Object.entries(priorities).map(([value, name]) => (
                        <option value={value} key={value}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className={`pc-filter pc-sort ${sortByDate ? "is-active" : ""}`}
                    aria-pressed={sortByDate}
                    onClick={() => setSortByDate(!sortByDate)}
                  >
                    <ArrowDownWideNarrow size={14} />
                    {tr("По сроку")}
                  </button>
                  <label className="pc-filter">
                    <Flag size={14} />
                    <select
                      aria-label={tr("Фильтр по метке")}
                      value={labelFilter}
                      onChange={(e) => setLabelFilter(e.target.value)}
                    >
                      <option value="all">{tr("Метки")}</option>
                      {[...new Set(scopeTasks.map((t) => t.label))].map((label) => (
                        <option key={label} value={label}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pc-filter">
                    <CalendarDays size={14} />
                    <select
                      aria-label={tr("Фильтр по сроку")}
                      value={dueFilter}
                      onChange={(e) => setDueFilter(e.target.value)}
                    >
                      <option value="all">{tr("Срок")}</option>
                      <option value="today">{tr("Сегодня · 8 окт.")}</option>
                      <option value="overdue">{tr("Просроченные · до 8 окт.")}</option>
                    </select>
                  </label>
                  <details className="pc-saved-filters">
                    <summary>
                      {tr("Сохранённые фильтры")} <ChevronDown size={14} />
                    </summary>
                    <div className="pc-saved-menu">
                      <label>
                        {tr("Название или номер задачи")}
                        <input
                          aria-label={tr("Название или номер задачи")}
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </label>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!filterName.trim()) return;
                          setSavedFilters((current) => [
                            ...current,
                            {
                              id: crypto.randomUUID(),
                              scope: filterScope,
                              name: filterName.trim(),
                              assignee,
                              priority,
                              status: statusScope,
                              label: labelFilter,
                              due: dueFilter,
                              query,
                              sort: sortByDate,
                            },
                          ]);
                          setFilterName("");
                        }}
                      >
                        <label>
                          {tr("Название набора")}
                          <input
                            aria-label={tr("Название набора фильтров")}
                            required
                            maxLength={48}
                            value={filterName}
                            onChange={(e) => setFilterName(e.target.value)}
                          />
                        </label>
                        <button type="submit" className="pc-secondary">
                          {tr("Сохранить набор")}
                        </button>
                      </form>
                      {savedFilters
                        .filter((f) => f.scope === filterScope)
                        .map((f) => (
                          <div className="pc-saved-row" key={f.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setAssignee(f.assignee);
                                setPriority(f.priority);
                                setStatusScope(f.status);
                                setLabelFilter(f.label);
                                setDueFilter(f.due);
                                setQuery(f.query);
                                setSortByDate(f.sort);
                              }}
                            >
                              {f.name}
                            </button>
                            <IconButton
                              label={tr("Удалить набор: {0}", f.name)}
                              onClick={() =>
                                setSavedFilters((current) => current.filter((item) => item.id !== f.id))
                              }
                            >
                              <X size={14} />
                            </IconButton>
                          </div>
                        ))}
                      {!savedFilters.some((f) => f.scope === filterScope) && (
                        <p>{tr("Сохраните текущие условия для этого раздела.")}</p>
                      )}
                    </div>
                  </details>
                  {activeFilters && (
                    <button type="button" className="pc-clear-filter" onClick={resetFilters}>
                      {tr("Сбросить")}
                      <X size={12} />
                    </button>
                  )}
                  {activeFilters && (
                    <div className="pc-active-filters" aria-label={tr("Активные фильтры")}>
                      {[
                        assignee !== "all" ? members.find((m) => m.id === assignee)?.name : "",
                        priority !== "all" ? priorities[priority as Priority] : "",
                        statusScope !== "all"
                          ? statusScope === "active"
                            ? tr("Активные")
                            : tr("Завершённые")
                          : "",
                        labelFilter !== "all" ? labelFilter : "",
                        dueFilter !== "all"
                          ? dueFilter === "today"
                            ? tr("Сегодня: 8 окт.")
                            : tr("Просроченные")
                          : "",
                        query,
                        sortByDate ? tr("По сроку") : "",
                      ]
                        .filter(Boolean)
                        .map((label, i) => (
                          <span key={i}>{label}</span>
                        ))}
                    </div>
                  )}
                </div>
              )}
              <div
                className={`pc-content ${selected && view !== "docs" && view !== "overview" ? "with-drawer" : ""}`}
              >
                <div className="pc-view-content">
                  {view === "board" && (
                    <div className="pc-board" aria-label={tr("Канбан-доска")}>
                      {columns.map((col) => {
                        const items = filtered.filter((t) => t.status === col.id);
                        const total = scopeTasks.filter((t) => t.status === col.id).length;
                        const steps = items.flatMap((t) => t.checklist);
                        const finished = steps.filter((item) => item.done).length;
                        const percent = steps.length ? Math.round((finished / steps.length) * 100) : 0;
                        return (
                          <section
                            key={col.id}
                            className={`pc-column ${col.color} ${dragColumn === col.id ? "drag-over" : ""}`}
                            aria-label={tr("Колонка {0}", col.name)}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragColumn(col.id);
                            }}
                            onDragLeave={() => setDragColumn(null)}
                            onDrop={(e) => dropTask(e, col.id)}
                          >
                            <header className="pc-column-heading">
                              <span className="pc-status-dot" />
                              <h2>{col.name}</h2>
                              <span
                                className="pc-column-count"
                                title={tr("Показано / всего задач в колонке")}
                              >
                                {items.length}/{total}
                              </span>
                              <IconButton
                                label={tr("Добавить задачу: {0}", col.name)}
                                onClick={() => openCreate(col.id)}
                              >
                                <Plus size={14} />
                              </IconButton>
                            </header>
                            <div
                              className="pc-column-progress"
                              title={tr("Выполненные пункты чек-листов видимых задач")}
                            >
                              <progress
                                max={100}
                                value={percent}
                                aria-label={tr("Прогресс чек-листов: {0}", col.name)}
                              />
                              <span>{steps.length ? `${percent}%` : "—"}</span>
                              <small>
                                {steps.length
                                  ? tr("{0}/{1} пунктов", finished, steps.length)
                                  : tr("Без чек-листов")}
                              </small>
                            </div>
                            <button
                              type="button"
                              className="pc-column-add"
                              onClick={() => openCreate(col.id)}
                            >
                              <Plus size={14} />
                              {tr("Добавить задачу")}
                            </button>
                            <div className="pc-column-cards">
                              {items.map((task) => (
                                <TaskCard
                                  key={task.id}
                                  task={task}
                                  selected={selectedId === task.id}
                                  onOpen={() => openTask(task.id)}
                                  onChecklistChange={(itemId) => toggleChecklistItem(task.id, itemId)}
                                  expanded={expandedChecklists.has(task.id)}
                                  onToggle={() => toggleChecklist(task.id)}
                                  onMention={() => mention(task)}
                                  onDrag={(e) => {
                                    e.dataTransfer.setData("application/x-polka-concept-task", task.id);
                                    e.dataTransfer.effectAllowed = "move";
                                  }}
                                />
                              ))}
                              {!items.length && (
                                <div className="pc-empty-column">
                                  {tr("Здесь пока тихо.")}
                                  <br />
                                  {tr("Добавьте первую задачу.")}
                                </div>
                              )}
                            </div>
                          </section>
                        );
                      })}
                      {section === "projects" && (
                        <button
                          type="button"
                          className="pc-create-column"
                          onClick={() => {
                            setColumnError("");
                            columnDialog.current?.showModal();
                          }}
                        >
                          <Plus size={18} /> {tr("Новая колонка")}
                        </button>
                      )}
                    </div>
                  )}
                  {view === "list" && (
                    <div className="pc-table-wrap">
                      <table className="pc-task-table">
                        <thead>
                          <tr>
                            <th>{tr("Задача")}</th>
                            <th>{tr("Статус")}</th>
                            <th>{tr("Исполнитель")}</th>
                            <th>{tr("Срок")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((task) => (
                            <Fragment key={task.id}>
                              <tr>
                                <td>
                                  <button type="button" onClick={() => openTask(task.id)}>
                                    <span className={`pc-table-dot ${task.status}`} />
                                    {task.title}
                                  </button>
                                  <ChecklistSummary
                                    task={task}
                                    expanded={expandedChecklists.has(task.id)}
                                    onToggle={() => toggleChecklist(task.id)}
                                    context="list"
                                  />
                                </td>
                                <td>
                                  <select
                                    aria-label={tr("Статус: {0}", task.title)}
                                    value={task.status}
                                    onChange={(e) =>
                                      updateTask(task.id, {
                                        status: e.target.value as Status,
                                      })
                                    }
                                  >
                                    {columnsOf(task.board).map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.name}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <Avatar id={task.assignee} small />
                                </td>
                                <td>{shortDate(task.due)}</td>
                              </tr>
                              {expandedChecklists.has(task.id) && (
                                <tr className="pc-checklist-row">
                                  <td colSpan={4}>
                                    <ChecklistItems
                                      task={task}
                                      context="list"
                                      onChange={(itemId) => toggleChecklistItem(task.id, itemId)}
                                    />
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          ))}
                        </tbody>
                      </table>
                      {!filtered.length && <p className="pc-empty">{tr("По этим фильтрам задач нет.")}</p>}
                    </div>
                  )}
                  {view === "calendar" && (
                    <div className="pc-calendar">
                      <div className="pc-calendar-title">
                        <h2>{tr("Октябрь 2026")}</h2>
                        <span>{tr("Сроки задач · демо")}</span>
                      </div>
                      <div className="pc-calendar-grid">
                        {[tr("Пн"), tr("Вт"), tr("Ср"), tr("Чт"), tr("Пт"), tr("Сб"), tr("Вс")].map((day) => (
                          <b key={day}>{day}</b>
                        ))}
                        {Array.from({ length: 35 }, (_, index) => {
                          const day = index - 2;
                          const valid = day >= 1 && day <= 31;
                          return (
                            <div className={`pc-calendar-day ${day === 7 ? "today" : ""}`} key={index}>
                              <span>{valid ? day : ""}</span>
                              {valid &&
                                filtered
                                  .filter((t) => Number(t.due.slice(-2)) === day)
                                  .map((task) => (
                                    <button
                                      type="button"
                                      key={task.id}
                                      className={task.status}
                                      onClick={() => openTask(task.id)}
                                    >
                                      {task.title}
                                    </button>
                                  ))}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {view === "timeline" && (
                    <div className="pc-timeline">
                      <div className="pc-timeline-heading">
                        <span>{tr("Октябрь 2026")}</span>
                        <div>
                          {Array.from({ length: 16 }, (_, i) => (
                            <b key={i}>{i + 5}</b>
                          ))}
                        </div>
                      </div>
                      {filtered.map((task) => (
                        <div className="pc-timeline-row" key={task.id}>
                          <button type="button" onClick={() => openTask(task.id)}>
                            {task.title}
                          </button>
                          <div>
                            <button
                              type="button"
                              className={`pc-time-bar ${task.status}`}
                              aria-label={tr("Открыть на таймлайне: {0}", task.title)}
                              style={{
                                left: `${(Math.max(0, Number(task.due.slice(-2)) - 8) / 16) * 100}%`,
                                width: "18.75%",
                              }}
                              onClick={() => openTask(task.id)}
                            >
                              <Avatar id={task.assignee} small />
                              {shortDate(task.due)}
                            </button>
                          </div>
                        </div>
                      ))}
                      <p className="pc-view-footnote">
                        {tr(
                          "В макете полосы условные. Зависимости, рабочие календари и расчёт графика реализуем в S07 / S12.",
                        )}
                      </p>
                    </div>
                  )}
                  {view === "docs" && (
                    <div className="pc-docs">
                      <div className="pc-doc-nav">
                        <h2>{tr("Знания проекта")}</h2>
                        <button
                          type="button"
                          className={document === "strategy" ? "is-active" : ""}
                          onClick={() => setDocument("strategy")}
                        >
                          <BookOpen size={15} />
                          {tr("Стратегия продукта")}
                        </button>
                        <button
                          type="button"
                          className={document === "start" ? "is-active" : ""}
                          onClick={() => setDocument("start")}
                        >
                          <FileText size={15} />
                          {tr("Старт команды")}
                        </button>
                        <span>{tr("2 страницы · демонстрационные")}</span>
                      </div>
                      <article className="pc-document">
                        <div className="pc-doc-eyebrow">
                          <BookOpen size={16} />
                          {tr("БАЗА ЗНАНИЙ / ПРОДУКТ")}
                        </div>
                        <h2>
                          {document === "strategy"
                            ? tr("Работа, которая складывается.")
                            : tr("Добро пожаловать на Полку.")}
                        </h2>
                        <p className="pc-doc-lead">
                          {document === "strategy"
                            ? tr("Меньше потерянного контекста. Больше ясности, спокойствия и общей работы.")
                            : tr(
                                "Здесь у каждого проекта есть своё место, а у каждой задачи — понятный следующий шаг.",
                              )}
                        </p>
                        <div className="pc-doc-callout">
                          <span>✦</span>
                          <p>
                            {tr(
                              "Задачи, люди и решения связаны. Важное не теряется в переписке и не живёт в десятке отдельных вкладок.",
                            )}
                          </p>
                        </div>
                        <h3>{tr("Наша цель")}</h3>
                        <textarea
                          aria-label={tr("Черновик цели продукта")}
                          value={docText}
                          onChange={(e) => setDocText(e.target.value)}
                          maxLength={3000}
                        />
                        <span className="pc-draft-label">
                          {tr(
                            "Локальный черновик макета · совместное редактирование есть на техническом стенде S00",
                          )}
                        </span>
                        <h3>{tr("Три принципа")}</h3>
                        <ol>
                          <li>
                            <b>{tr("Контекст рядом.")}</b> {tr("Обсуждение и документы доступны из задачи.")}
                          </li>
                          <li>
                            <b>{tr("Один объект — разные виды.")}</b>{" "}
                            {tr("Доска, список и календарь показывают ту же работу.")}
                          </li>
                          <li>
                            <b>{tr("Понятно с первого взгляда.")}</b>{" "}
                            {tr("Видны следующий шаг, срок и ответственный.")}
                          </li>
                        </ol>
                        <h3>{tr("Связанная работа")}</h3>
                        <div className="pc-doc-related">
                          {tasks
                            .filter((t) => t.project === "product" && t.status === "doing")
                            .slice(0, 3)
                            .map((task) => (
                              <button
                                type="button"
                                key={task.id}
                                onClick={() => {
                                  setView("board");
                                  setProjectId("product");
                                  openTask(task.id);
                                }}
                              >
                                <CheckSquare2 size={15} />
                                {task.title}
                                <ArrowUpRight size={13} />
                              </button>
                            ))}
                        </div>
                      </article>
                    </div>
                  )}
                  {view === "overview" && (
                    <div className="pc-overview">
                      <div className="pc-overview-cards">
                        <div>
                          <span>{tr("Всего задач")}</span>
                          <strong>{scopeTasks.length}</strong>
                          <small>{tr("На выбранной полке")}</small>
                        </div>
                        <div>
                          <span>{tr("В работе")}</span>
                          <strong>{scopeTasks.filter((t) => t.status === "doing").length}</strong>
                          <small>{tr("В фокусе команды")}</small>
                        </div>
                        <div>
                          <span>{tr("Завершено")}</span>
                          <strong>
                            {Math.round(
                              (scopeTasks.filter((t) => t.status === "done").length /
                                Math.max(1, scopeTasks.length)) *
                                100,
                            )}
                            <em>%</em>
                          </strong>
                          <small>{tr("От всех задач проекта")}</small>
                        </div>
                      </div>
                      <section className="pc-overview-panel">
                        <h2>{tr("Как движется работа")}</h2>
                        <p>{tr("Пример сводки по демонстрационным задачам.")}</p>
                        {columns.map((col) => (
                          <div className="pc-overview-row" key={col.id}>
                            <span>{col.name}</span>
                            <div>
                              <span
                                className={col.color}
                                style={{
                                  width: `${(scopeTasks.filter((t) => t.status === col.id).length / Math.max(1, scopeTasks.length)) * 100}%`,
                                }}
                              />
                            </div>
                            <b>{scopeTasks.filter((t) => t.status === col.id).length}</b>
                          </div>
                        ))}
                      </section>
                      <section className="pc-overview-panel">
                        <h2>{tr("Ближайшие задачи")}</h2>
                        {scopeTasks
                          .filter((t) => t.status !== "done")
                          .sort((a, b) => a.due.localeCompare(b.due))
                          .slice(0, 4)
                          .map((t) => (
                            <button
                              className="pc-upcoming"
                              type="button"
                              key={t.id}
                              onClick={() => {
                                setView("board");
                                openTask(t.id);
                              }}
                            >
                              <Avatar id={t.assignee} small />
                              <span>{t.title}</span>
                              <small>{shortDate(t.due)}</small>
                              <ChevronRight size={14} />
                            </button>
                          ))}
                      </section>
                    </div>
                  )}
                </div>
                {selected && view !== "docs" && view !== "overview" && (
                  <aside className="pc-drawer" aria-label={tr("Детали задачи")} data-testid="concept-drawer">
                    <header className="pc-drawer-top">
                      <span>
                        {selected.id.startsWith("DEMO-") ? tr("Новая задача · демо") : selected.id}
                        <span> / </span>
                        {projects.find((p) => p.id === selected.project)?.name}
                      </span>
                      <div>
                        <IconButton label={tr("Скопировать ссылку на задачу")} onClick={() => void share()}>
                          <Link2 size={15} />
                        </IconButton>
                        <IconButton label={tr("Закрыть детали задачи")} onClick={closeTask}>
                          <X size={17} />
                        </IconButton>
                      </div>
                    </header>
                    <div className="pc-drawer-scroll">
                      <h2>{selected.title}</h2>
                      <div className="pc-detail-badges">
                        <span className="pc-tag purple">{selected.label}</span>
                        <label className={`pc-status-select ${selected.status}`}>
                          <span className="pc-status-dot" />
                          <select
                            aria-label={tr("Статус открытой задачи")}
                            value={selected.status}
                            onChange={(e) =>
                              updateTask(selected.id, {
                                status: e.target.value as Status,
                              })
                            }
                          >
                            {columnsOf(selected.board).map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <p className="pc-detail-description">
                        {selected.description ||
                          tr("Добавьте описание на этапе реализации полноценной задачи S02.")}
                      </p>
                      <dl className="pc-task-fields">
                        <div>
                          <dt>
                            <LayoutGrid size={14} />
                            {tr("Доска")}
                          </dt>
                          <dd>
                            <select
                              aria-label={tr("Доска открытой задачи")}
                              value={selected.board}
                              onChange={(e) => {
                                const destination = boards.find(
                                  (b) =>
                                    b.id === e.target.value && b.project === selected.project && !b.archived,
                                );
                                if (!destination) return;
                                const firstColumn = (boardColumns[destination.id] ?? defaultColumns)[0]!;
                                updateTask(selected.id, { board: destination.id, status: firstColumn.id });
                                setActiveBoardIds((current) => ({
                                  ...current,
                                  [selected.project]: destination.id,
                                }));
                                resetFilters();
                              }}
                            >
                              {boards
                                .filter((b) => b.project === selected.project && !b.archived)
                                .map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                  </option>
                                ))}
                            </select>
                          </dd>
                        </div>
                        <div>
                          <dt>
                            <Users size={14} />
                            {tr("Исполнитель")}
                          </dt>
                          <dd>
                            <Avatar id={selected.assignee} small />
                            <select
                              aria-label={tr("Исполнитель открытой задачи")}
                              value={selected.assignee}
                              onChange={(e) =>
                                updateTask(selected.id, {
                                  assignee: e.target.value,
                                })
                              }
                            >
                              {members.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          </dd>
                        </div>
                        <div>
                          <dt>
                            <CalendarDays size={14} />
                            {tr("Срок")}
                          </dt>
                          <dd>
                            <input
                              type="date"
                              aria-label={tr("Срок открытой задачи")}
                              value={selected.due}
                              onChange={(e) => {
                                if (e.target.value)
                                  updateTask(selected.id, {
                                    due: e.target.value,
                                  });
                              }}
                            />
                          </dd>
                        </div>
                        <div>
                          <dt>
                            <Flag size={14} />
                            {tr("Приоритет")}
                          </dt>
                          <dd>
                            <select
                              aria-label={tr("Приоритет открытой задачи")}
                              className={`priority-${selected.priority}`}
                              value={selected.priority}
                              onChange={(e) =>
                                updateTask(selected.id, {
                                  priority: e.target.value as Priority,
                                })
                              }
                            >
                              {Object.entries(priorities).map(([value, name]) => (
                                <option key={value} value={value}>
                                  {name}
                                </option>
                              ))}
                            </select>
                          </dd>
                        </div>
                      </dl>
                      <section className="pc-checklist">
                        <h3>
                          {tr("Чек-лист")}
                          <span>
                            {selected.checklist.filter((item) => item.done).length}/
                            {selected.checklist.length}
                          </span>
                        </h3>
                        <div className="pc-check-progress">
                          <span
                            style={{
                              width: `${selected.checklist.length ? (selected.checklist.filter((item) => item.done).length / selected.checklist.length) * 100 : 0}%`,
                            }}
                          />
                        </div>
                        <ChecklistItems
                          task={selected}
                          context="drawer"
                          onChange={(itemId) => toggleChecklistItem(selected.id, itemId)}
                        />
                      </section>
                      {!!selected.subtasks?.length && (
                        <section className="pc-detail-subtasks" aria-label={tr("Подзадачи открытой задачи")}>
                          <h3>
                            {tr("Подзадачи")}
                            <span>
                              {selected.subtasks.filter((child) => child.done).length}/
                              {selected.subtasks.length}
                            </span>
                          </h3>
                          <SubtaskList task={selected} />
                        </section>
                      )}
                      <div className="pc-detail-team">
                        <h3>{tr("Участники")}</h3>
                        <AvatarGroup />
                        <span>{tr("Весь контекст — вместе")}</span>
                      </div>
                      <div className="pc-detail-tabs">
                        <button
                          type="button"
                          className={detailTab === "discussion" ? "is-active" : ""}
                          onClick={() => setDetailTab("discussion")}
                        >
                          {tr("Обсуждение")}
                          <span>{selected.comments.length}</span>
                        </button>
                        <button
                          type="button"
                          className={detailTab === "context" ? "is-active" : ""}
                          onClick={() => setDetailTab("context")}
                        >
                          {tr("Контекст")}
                        </button>
                      </div>
                      {detailTab === "discussion" ? (
                        <div className="pc-comments">
                          {selected.comments.length === 0 && (
                            <p className="pc-comment-empty">
                              {tr("Первое сообщение даст команде контекст.")}
                            </p>
                          )}
                          {selected.comments.map((item) => (
                            <div className="pc-comment" key={item.id}>
                              <Avatar id={item.author} small />
                              <div>
                                <b>
                                  {members.find((m) => m.id === item.author)?.name}
                                  <time>{item.time}</time>
                                </b>
                                <p>{item.text}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="pc-linked-context">
                          <h3>{tr("Связанные документы")}</h3>
                          <button type="button" onClick={() => showDocument("strategy")}>
                            <FileText size={16} />
                            <span>
                              {tr("Стратегия продукта")}
                              <small>{tr("База знаний / Продукт")}</small>
                            </span>
                            <ArrowUpRight size={14} />
                          </button>
                          <p>
                            {selected.files > 0
                              ? tr(
                                  "{0} вложения показаны счётчиком. Работа с файлами подключается в S04.",
                                  selected.files,
                                )
                              : tr(
                                  "К задаче можно будет прикрепить документы, файлы и связи с другой работой.",
                                )}
                          </p>
                        </div>
                      )}
                    </div>
                    <form
                      className="pc-comment-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!comment.trim()) return;
                        updateTask(selected.id, {
                          comments: [
                            ...selected.comments,
                            {
                              id: crypto.randomUUID(),
                              author: "alina",
                              text: comment.trim(),
                              time: tr("Только что · макет"),
                            },
                          ],
                        });
                        setComment("");
                      }}
                    >
                      <textarea
                        ref={commentRef}
                        aria-label={tr("Сообщение в обсуждении задачи")}
                        placeholder={tr("Написать команде…")}
                        value={comment}
                        maxLength={2000}
                        onChange={(e) => setComment(e.target.value)}
                      />
                      <div>
                        <span>
                          <MessageSquare size={12} />
                          {tr("Обсуждение в макете")}
                        </span>
                        <button
                          type="submit"
                          disabled={!comment.trim()}
                          aria-label={tr("Отправить сообщение в макете")}
                        >
                          <ArrowUpRight size={17} />
                        </button>
                      </div>
                    </form>
                  </aside>
                )}
              </div>
            </>
          )}
          {section === "inbox" && (
            <div className="pc-inbox">
              <div className="pc-inbox-heading">
                <h2>{tr("Важное для вас")}</h2>
                <span>{tr("3 демонстрационных обновления")}</span>
              </div>
              {[
                {
                  id: "PLK-142",
                  member: "max",
                  title: tr("Максим ответил в обсуждении"),
                  text: tr("Дизайн главной страницы · Вторая концепция выглядит очень хорошо."),
                  icon: <MessageSquare size={15} />,
                },
                {
                  id: "PLK-158",
                  member: "dasha",
                  title: tr("Задача ждёт проверки"),
                  text: tr("Библиотека компонентов · Новые варианты готовы к обсуждению."),
                  icon: <CheckCheck size={15} />,
                },
                {
                  id: "PLK-160",
                  member: "alina",
                  title: tr("Новая задача на вашей полке"),
                  text: tr("Исследовать сценарии команды · Дизайн"),
                  icon: <Plus size={15} />,
                },
              ].map((item) => {
                const task = tasks.find((t) => t.id === item.id);
                const board = boards.find((b) => b.id === task?.board);
                const open = () => {
                  if (!task) return;
                  setArchivedNotice(null);
                  setProjectId(task.project);
                  setSection("projects");
                  setView("board");
                  openTask(task.id);
                };
                return (
                  <Fragment key={item.id}>
                    <button
                      type="button"
                      className="pc-inbox-item"
                      onClick={() => {
                        // A task on an archived board is not shown as if its board were active.
                        if (board?.archived) setArchivedNotice(item.id);
                        else open();
                      }}
                    >
                      <Avatar id={item.member} />
                      <div>
                        <b>{item.title}</b>
                        <p>{item.text}</p>
                        <span>{tr("Сегодня · демонстрация")}</span>
                      </div>
                      {item.icon}
                      <span className="pc-demo-dot" />
                    </button>
                    {archivedNotice === item.id && board?.archived && (
                      <div className="pc-inbox-archived" role="status">
                        <span>{tr("Задача на доске «{0}», доска в архиве.", board.name)}</span>
                        <button
                          type="button"
                          className="pc-secondary"
                          onClick={() => {
                            setBoards((current) =>
                              current.map((b) => (b.id === board.id ? { ...b, archived: false } : b)),
                            );
                            open();
                          }}
                        >
                          {tr("Восстановить доску и открыть задачу")}
                        </button>
                      </div>
                    )}
                  </Fragment>
                );
              })}
            </div>
          )}
          {section === "team" && (
            <div className="pc-team-view">
              <div className="pc-team-intro">
                <h2>{tr("Хорошая работа начинается с команды.")}</h2>
                <p>{tr("Демонстрационные участники. Корпоративные приглашения и роли — в S01.")}</p>
              </div>
              {members.map((member) => (
                <div className="pc-member-row" key={member.id}>
                  <Avatar id={member.id} />
                  <div>
                    <b>{member.name}</b>
                    <small>
                      {member.id === "alina"
                        ? tr("Вы · руководитель проекта")
                        : member.id === "anton"
                          ? tr("Разработка")
                          : member.id === "dasha"
                            ? tr("Дизайн и коммуникации")
                            : tr("Продукт")}
                    </small>
                  </div>
                  <span>
                    {tasksLabel(tasks.filter((t) => t.assignee === member.id && t.status !== "done").length)}{" "}
                    {tr("в работе")}
                  </span>
                  <button
                    type="button"
                    className="pc-secondary"
                    onClick={() => {
                      setView("list");
                      setAssignee(member.id);
                      setSelectedId(null);
                      setSection("projects");
                      setProjectId("product");
                    }}
                  >
                    {tr("Задачи в продукте")}
                    <ArrowUpRight size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
      {toast && (
        <div role="status" className="pc-toast">
          <Check size={15} />
          {toast}
        </div>
      )}
      <dialog
        ref={searchDialog}
        className="pc-create-dialog pc-search-dialog"
        aria-labelledby="global-search-title"
      >
        <div className="pc-dialog-heading">
          <h2 id="global-search-title">{tr("Поиск по полке")}</h2>
          <IconButton label={tr("Закрыть поиск")} onClick={() => searchDialog.current?.close()}>
            <X size={19} />
          </IconButton>
        </div>
        <label className="pc-global-input">
          <Search size={19} />
          <input
            ref={searchRef}
            autoFocus
            aria-label={tr("Глобальный поиск в макете")}
            placeholder={tr("Задачи, документы, люди…")}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </label>
        <div className="pc-search-kinds" aria-label={tr("Категория поиска")}>
          {[
            ["all", tr("Всё")],
            ["tasks", tr("Задачи")],
            ["docs", tr("Документы")],
            ["people", tr("Люди")],
          ].map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={searchKind === id}
              onClick={() => setSearchKind(id!)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="pc-search-results">
          {(searchKind === "all" || searchKind === "tasks") && (
            <section>
              <h3>
                {tr("Задачи ·")} {foundTasks.length}
              </h3>
              {foundTasks.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    chooseProject(t.project);
                    openTask(t.id);
                    searchDialog.current?.close();
                  }}
                >
                  <CheckSquare2 size={17} />
                  <span>
                    {t.title}
                    <small>
                      {t.id} · {projects.find((p) => p.id === t.project)?.name}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          )}
          {(searchKind === "all" || searchKind === "docs") && (
            <section>
              <h3>
                {tr("Документы ·")} {foundDocs.length}
              </h3>
              {foundDocs.map((d) => (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => {
                    chooseProject("product");
                    showDocument(d.id);
                    searchDialog.current?.close();
                  }}
                >
                  <FileText size={17} />
                  <span>
                    {d.title}
                    <small>{tr("Продукт · база знаний")}</small>
                  </span>
                </button>
              ))}
            </section>
          )}
          {(searchKind === "all" || searchKind === "people") && (
            <section>
              <h3>
                {tr("Люди ·")} {foundPeople.length}
              </h3>
              {foundPeople.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  onClick={() => {
                    chooseSection("team");
                    searchDialog.current?.close();
                  }}
                >
                  <Avatar id={m.id} small />
                  <span>
                    {m.name}
                    <small>{tr("Участник демонстрационных проектов")}</small>
                  </span>
                </button>
              ))}
            </section>
          )}
          {!foundTasks.length && !foundDocs.length && !foundPeople.length && (
            <p>{tr("Ничего не найдено. Попробуйте другой запрос.")}</p>
          )}
        </div>
        <p className="pc-search-note">{tr("Поиск по демонстрационным данным · изменения до перезагрузки")}</p>
      </dialog>
      <dialog ref={columnDialog} className="pc-create-dialog" aria-labelledby="column-dialog-title">
        <form onSubmit={submitColumn}>
          <div className="pc-dialog-heading">
            <h2 id="column-dialog-title">{tr("Новая колонка")}</h2>
            <IconButton label={tr("Закрыть создание колонки")} onClick={() => columnDialog.current?.close()}>
              <X size={18} />
            </IconButton>
          </div>
          <label>
            {tr("Название")}
            <input
              autoFocus
              required
              maxLength={48}
              aria-label={tr("Название колонки")}
              value={columnTitle}
              onChange={(e) => {
                setColumnTitle(e.target.value);
                setColumnError("");
              }}
              placeholder={tr("Например, Уточнение")}
            />
          </label>
          {columnError && <p role="alert">{columnError}</p>}
          <div className="pc-dialog-actions">
            <small>{tr("На доске «{0}» проекта «{1}»", activeBoard.name, project.name)}</small>
            <button type="submit" className="pc-primary">
              {tr("Создать колонку")}
            </button>
          </div>
        </form>
      </dialog>
      <dialog ref={createDialog} className="pc-create-dialog" aria-labelledby="pc-create-title">
        <form onSubmit={submitTask}>
          <div className="pc-dialog-top">
            <span className="pc-project-icon sand">
              <Plus size={18} />
            </span>
            <IconButton label={tr("Закрыть создание задачи")} onClick={() => createDialog.current?.close()}>
              <X />
            </IconButton>
          </div>
          <h2 id="pc-create-title">{tr("Новая задача")}</h2>
          <p>
            {project.name} {tr("· демонстрационный макет")}
          </p>
          <label>
            {tr("Что нужно сделать?")}
            <input
              autoFocus
              required
              aria-label={tr("Название задачи в макете")}
              maxLength={200}
              value={newTitle}
              placeholder={tr("Например, собрать обратную связь")}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </label>
          <div className="pc-dialog-fields">
            <label>
              {tr("Колонка")}
              <select
                aria-label={tr("Колонка новой задачи")}
                value={createStatus}
                onChange={(e) => setCreateStatus(e.target.value as Status)}
              >
                {columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {tr("Исполнитель")}
              <select value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)}>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="pc-dialog-actions">
            <small>{tr("Сохранится только в этом макете.")}</small>
            <button type="submit" className="pc-add-task" disabled={!newTitle.trim()}>
              <Plus size={15} />
              {tr("Создать задачу")}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
