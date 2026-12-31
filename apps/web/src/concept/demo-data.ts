import { localDateFormat, tr } from "@polka/ui/locale";
// Synthetic UI-only fixtures. Never use these as an alternate business model.
export type Status = "idea" | "doing" | "review" | "done" | `custom-${string}`;
export type Priority = "high" | "medium" | "low";
export type View = "board" | "list" | "calendar" | "timeline" | "docs" | "overview";
export type Section = "projects" | "my" | "inbox" | "team" | "favorites";
export interface Member {
  id: string;
  name: string;
  initials: string;
  color: string;
}
export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}
export interface Comment {
  id: string;
  author: string;
  text: string;
  time: string;
}
export interface ConceptTask {
  id: string;
  title: string;
  project: string;
  board: string;
  status: Status;
  priority: Priority;
  label: string;
  assignee: string;
  due: string;
  description: string;
  checklist: ChecklistItem[];
  subtasks?: { id: string; title: string; done: boolean }[];
  comments: Comment[];
  files: number;
}
export const members: Member[] = [
  {
    id: "alina",
    get name() {
      return tr("Алина Морозова");
    },
    get initials() {
      return tr("АМ");
    },
    color: "sand",
  },
  {
    id: "max",
    get name() {
      return tr("Максим Волков");
    },
    get initials() {
      return tr("МВ");
    },
    color: "sage",
  },
  {
    id: "dasha",
    get name() {
      return tr("Дарья Соколова");
    },
    get initials() {
      return tr("ДС");
    },
    color: "rose",
  },
  {
    id: "anton",
    get name() {
      return tr("Антон Белов");
    },
    get initials() {
      return tr("АБ");
    },
    color: "blue",
  },
];
export const projects = [
  {
    id: "product",
    get name() {
      return tr("Продукт");
    },
    color: "blue",
    get description() {
      return tr("Делаем работу команды проще. Один проект, весь контекст.");
    },
  },
  {
    id: "marketing",
    get name() {
      return tr("Маркетинг");
    },
    color: "orange",
    get description() {
      return tr("Идеи, кампании и истории, которые хочется рассказать.");
    },
  },
  {
    id: "design",
    get name() {
      return tr("Дизайн");
    },
    color: "purple",
    get description() {
      return tr("От первого эскиза до продуманного пользовательского опыта.");
    },
  },
  {
    id: "engineering",
    get name() {
      return tr("Разработка");
    },
    color: "sage",
    get description() {
      return tr("Надёжная основа продукта и понятный процесс разработки.");
    },
  },
  {
    id: "clients",
    get name() {
      return tr("Клиенты");
    },
    color: "rose",
    get description() {
      return tr("Общий контекст клиентских проектов и договорённостей.");
    },
  },
];
export const columns: {
  id: Status;
  name: string;
  color: string;
  hint: string;
}[] = [
  {
    id: "idea",
    get name() {
      return tr("Идеи");
    },
    color: "purple",
    get hint() {
      return tr("Всё начинается здесь");
    },
  },
  {
    id: "doing",
    get name() {
      return tr("В работе");
    },
    color: "blue",
    get hint() {
      return tr("В фокусе команды");
    },
  },
  {
    id: "review",
    get name() {
      return tr("На проверке");
    },
    color: "orange",
    get hint() {
      return tr("Ещё один шаг");
    },
  },
  {
    id: "done",
    get name() {
      return tr("Готово");
    },
    color: "sage",
    get hint() {
      return tr("Можно гордиться");
    },
  },
];
export const priorities: Record<Priority, string> = {
  get high() {
    return tr("Высокий");
  },
  get medium() {
    return tr("Средний");
  },
  get low() {
    return tr("Обычный");
  },
};
type Seed = [string, string, Status, Priority, string, string, string, number];
const seeds: Seed[] = [
  [tr("Дизайн главной страницы"), "product", "doing", "high", tr("Дизайн"), "alina", "2026-10-09", 2],
  [tr("Новый лендинг"), "product", "idea", "high", tr("Маркетинг"), "dasha", "2026-10-15", 0],
  [
    tr("Добавить интеграцию с Notion"),
    "product",
    "idea",
    "medium",
    tr("Интеграции"),
    "anton",
    "2026-10-16",
    0,
  ],
  [tr("Мобильное приложение"), "product", "idea", "low", tr("Продукт"), "max", "2026-10-20", 0],
  [tr("API для команды"), "product", "doing", "medium", tr("Разработка"), "anton", "2026-10-12", 1],
  [tr("Онбординг пользователей"), "product", "doing", "high", tr("Продукт"), "max", "2026-10-13", 1],
  [tr("Система уведомлений"), "product", "review", "medium", tr("Разработка"), "anton", "2026-10-08", 0],
  [tr("Аналитика для команд"), "product", "review", "low", tr("Продукт"), "max", "2026-10-09", 0],
  [tr("Экспорт в CSV"), "product", "review", "medium", tr("Интеграции"), "alina", "2026-10-09", 0],
  [tr("Авторизация через SSO"), "product", "done", "high", tr("Разработка"), "anton", "2026-10-06", 0],
  [tr("Базовая доска задач"), "product", "done", "medium", tr("Продукт"), "max", "2026-10-05", 0],
  [tr("Приглашение в команду"), "product", "done", "low", tr("Продукт"), "alina", "2026-10-06", 0],
  [tr("Общие принципы продукта"), "product", "done", "low", tr("Дизайн"), "dasha", "2026-10-02", 1],
  [tr("Кампания запуска"), "marketing", "doing", "high", tr("Маркетинг"), "dasha", "2026-10-12", 1],
  [tr("Контент-план на октябрь"), "marketing", "idea", "medium", tr("Контент"), "alina", "2026-10-14", 0],
  [
    tr("Письмо первым пользователям"),
    "marketing",
    "review",
    "medium",
    tr("Контент"),
    "dasha",
    "2026-10-08",
    0,
  ],
  [tr("Библиотека компонентов"), "design", "doing", "high", tr("Дизайн"), "alina", "2026-10-12", 2],
  [tr("Навигация рабочей полки"), "design", "review", "medium", tr("Дизайн"), "dasha", "2026-10-09", 0],
  [
    tr("Исследовать сценарии команды"),
    "design",
    "idea",
    "medium",
    tr("Исследования"),
    "alina",
    "2026-10-15",
    0,
  ],
  [tr("Нагрузочный профиль"), "engineering", "doing", "high", tr("Разработка"), "anton", "2026-10-16", 0],
  [tr("Резервное копирование"), "engineering", "idea", "high", tr("Инфраструктура"), "max", "2026-10-19", 0],
  [tr("Контракт событий"), "engineering", "done", "medium", tr("Разработка"), "anton", "2026-10-05", 1],
  [tr("Запуск клиентского портала"), "clients", "doing", "high", tr("Клиенты"), "max", "2026-10-14", 0],
  [tr("Согласовать бриф"), "clients", "review", "medium", tr("Клиенты"), "alina", "2026-10-09", 1],
];
export function createDemoTasks(): ConceptTask[] {
  return seeds.map(([title, project, status, priority, label, assignee, due, files], index) => ({
    id: `PLK-${142 + index}`,
    title,
    project,
    board: `${project}-main`,
    status,
    priority,
    label,
    assignee,
    due,
    files,
    description:
      index === 0
        ? tr(
            "Обновить дизайн главной страницы с учётом новой айдентики. Сделать несколько вариантов и проверить, насколько быстро пользователь понимает, с чего начать работу.",
          )
        : tr(
            "Подготовить результат по задаче «{0}». Собрать контекст, согласовать решение с командой и зафиксировать итог в проекте.",
            title,
          ),
    checklist: [
      tr("Подобрать референсы"),
      tr("Сделать 2–3 концепции"),
      tr("Согласовать с командой"),
      tr("Подготовить результат"),
    ].map((text, i) => ({
      id: `check-${index}-${i}`,
      text,
      done: status === "done" || i < (index === 0 ? 2 : index % 4),
    })),
    subtasks:
      index === 0
        ? [
            { id: "PLK-201", title: tr("Собрать референсы"), done: true },
            { id: "PLK-202", title: tr("Подготовить прототип"), done: true },
            {
              id: "PLK-203",
              title: tr("Проверить мобильную версию"),
              done: false,
            },
            {
              id: "PLK-204",
              title: tr("Передать макеты в разработку"),
              done: false,
            },
          ]
        : [],
    comments:
      index === 0
        ? [
            {
              id: "comment-1",
              author: "max",
              text: tr(
                "Вторая концепция выглядит очень хорошо. Давайте оставим больше воздуха в шапке, а задачи сделаем компактнее.",
              ),
              time: tr("Сегодня, 10:24"),
            },
            {
              id: "comment-2",
              author: "alina",
              text: tr("Согласна. Обновлю вариант и приложу его сюда — весь контекст останется в задаче."),
              time: tr("Сегодня, 10:31"),
            },
          ]
        : [],
  }));
}
export function shortDate(date: string) {
  const value = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(value.getTime())
    ? tr("Без срока")
    : localDateFormat({
        day: "numeric",
        month: "short",
        timeZone: "UTC",
      }).format(value);
}
export function columnName(status: Status) {
  return columns.find((c) => c.id === status)?.name ?? status;
}
