import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { qaOrigin } from "../qa/origin.mjs";
if (process.env.POLKA_REFERENCE_CONFIRM !== "alice")
  throw Error("Set POLKA_REFERENCE_CONFIRM=alice to create the explicitly requested demonstration data");
const origin = qaOrigin();
const root = process.env.POLKA_REFERENCE_STATE_DIR ?? "/workspace/.local/design-night",
  file = root + "/example-state.json";
const state = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { commands: {} };
const persist = () => writeFileSync(file, JSON.stringify(state, null, 2) + "\n");
const b = await chromium.launch(),
  c = await b.newContext({
    ignoreHTTPSErrors: true,
    locale: "ru-RU",
    viewport: { width: 1440, height: 960 },
  }),
  p = await c.newPage();
async function api(path, method = "GET", body) {
  const r = await p.evaluate(
    async ({ path, method, body }) => {
      const k = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:"));
      const user = k ? JSON.parse(sessionStorage.getItem(k)) : null;
      if (!user?.access_token) throw Error("Authenticated session missing");
      const r = await fetch(path, {
        method,
        headers: {
          Authorization: "Bearer " + user.access_token,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, data: await r.json() };
    },
    { path, method, body },
  );
  if (r.status >= 400) throw Error(method + " " + path + " " + r.status + " " + JSON.stringify(r.data));
  return r.data;
}
async function once(key, path, method, payload, expectedVersion, extra = {}) {
  let x = state.commands[key];
  if (x?.result) return x.result;
  if (!x) {
    x = state.commands[key] = {
      body: {
        commandId: randomUUID(),
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        ...extra,
        payload,
      },
    };
    persist();
  }
  x.result = await api(path, method, x.body);
  persist();
  return x.result;
}
const doc = (parts) => ({
  type: "doc",
  content: parts.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});
try {
  await p.goto(origin);
  await p.getByRole("button", { name: "Войти в ПОЛКУ" }).waitFor();
  await p.screenshot({ path: root + "/before-login.png" });
  await p.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
  await p.locator("#username").waitFor();
  await p.screenshot({ path: root + "/before-keycloak.png" });
  await p.locator("#username").fill("alice");
  await p.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD);
  await p.locator("#kc-login").click();
  await p.getByTestId("working-shell").waitFor({ timeout: 30000 });
  const me = await api("/api/v1/me");
  if (
    !state.commands.project &&
    (await api("/api/v1/projects")).some((x) => x.name === "ПОЛКА — эталонный проект")
  )
    throw Error(
      "Reference project already exists. Restore its saved example-state.json; refusing to create a duplicate or overwrite it.",
    );
  const project = await once("project", "/api/v1/projects", "POST", { name: "ПОЛКА — эталонный проект" });
  state.projectId = project.id;
  persist();
  const boards = await api(`/api/v1/projects/${project.id}/boards`);
  const board = boards[0];
  await once(
    "board-name",
    `/api/v1/projects/${project.id}/board-commands`,
    "POST",
    { action: "renameBoard", boardId: board.id, name: "Разработка" },
    board.version,
  );
  const secondary = await once("design-board", `/api/v1/projects/${project.id}/board-commands`, "POST", {
    action: "createBoard",
    name: "Дизайн",
  });
  const columns = await api(`/api/v1/boards/${board.id}/columns`);
  const column = (status) => columns.find((x) => x.state === status);
  const plans = [
    [
      "foundation",
      "Основа проекта и Docker Compose",
      "done",
      "2026-10-07",
      "2026-10-08",
      "medium",
      ["Окружение и миграции", "Git, контракты и границы модулей"],
      "Подготовить окружение и проверить основные операции.",
    ],
    [
      "identity",
      "Вход, права и личная полка",
      "done",
      "2026-10-08",
      "2026-10-09",
      "high",
      ["Вход через Keycloak", "Матрица ролей и текущие ACL"],
      "Проверить роли и приглашения на демонстрационных данных.",
    ],
    [
      "tasks",
      "Задачи, подзадачи и свои стикеры",
      "done",
      "2026-10-09",
      "2026-10-10",
      "medium",
      ["Редактирование описания", "Чек-листы и сроки", "Стикеры и связи"],
      "F-009…F-013 реализованы.",
    ],
    [
      "collab",
      "Обсуждения и совместная работа",
      "done",
      "2026-10-09",
      "2026-10-10",
      "medium",
      ["Обсуждение задач", "Уведомления и realtime"],
      "F-018…F-021: код интегрирован; инфраструктурные ограничения файлов отдельно.",
    ],
    [
      "documents",
      "Документы и гибкие реестры",
      "done",
      "2026-10-09",
      "2026-10-11",
      "medium",
      ["Блочный редактор", "Таблицы и представления"],
      "F-022…F-029 реализованы и переданы на ревью.",
    ],
    [
      "recurrence",
      "Шаблоны задач и повторения",
      "done",
      "2026-10-11",
      "2026-10-11",
      "medium",
      ["Сохранение шаблона", "План повторений", "Восстановление worker без дублей"],
      "F-032: ключевые проверки выполнены; независимое ревью отдельно.",
    ],
    [
      "design",
      "Довести интерфейс до утверждённого концепта",
      "doing",
      "2026-10-11",
      "2026-10-12",
      "high",
      ["Чистые карточки и удобные колонки", "Панель задачи и редактор", "Стиль страницы входа"],
      "Упростить навигацию и выделить основные действия.",
    ],
    [
      "planning",
      "Проверить календарь и диаграмму Гантта",
      "doing",
      "2026-10-11",
      "2026-10-12",
      "high",
      ["Месяц и неделя без смещения", "Периоды задач и FS-связи", "Адаптивный мобильный режим"],
      "На эталонных данных проверить длинные названия, даты, прокрутку и открытие задач.",
    ],
    [
      "rules",
      "Простые правила и обязательные поля",
      "todo",
      "2026-10-12",
      "2026-10-14",
      "high",
      ["Условия правила", "Действия и проверка обязательных полей"],
      "F-033 — следующий функциональный пакет после дизайна.",
    ],
    [
      "export",
      "Экспорт данных проекта",
      "todo",
      "2026-10-14",
      "2026-10-15",
      "medium",
      ["Проверка прав источника", "Безопасный CSV и отчёт выгрузки"],
      "Проверить поиск по названию и номеру задачи.",
    ],
    [
      "search",
      "Единый поиск задач и документов",
      "todo",
      "2026-10-15",
      "2026-10-16",
      "medium",
      ["Поиск по доступным данным", "Удобные результаты и переходы"],
      "F-036. Результаты не раскрывают недоступные источники.",
    ],
    [
      "release",
      "Подготовить выпуск и пилот команды",
      "todo",
      "2026-10-16",
      "2026-10-20",
      "high",
      ["Настоящий backup/restore", "Нагрузочные испытания", "Подготовка 14-дневного пилота"],
      "Проверить резервное копирование и подготовить пробный запуск.",
    ],
  ];
  for (const [key, title, status, startDate, dueDate, priority, children, note] of plans) {
    const t = await once(key, "/api/v1/tasks", "POST", {
      projectId: project.id,
      boardId: board.id,
      columnId: column("todo").id,
      title,
      priority,
      type: "feature",
      startDate,
      dueDate,
      assigneeIds: [me.id],
      description: doc([note, "Демонстрационный проект Полки. Сроки и задачи приведены для примера."]),
    });
    if (status === "done" && !state.commands[key + "-status"]?.result) {
      const current = await api(`/api/v1/tasks/${t.id}`);
      if (current.status === "done")
        await once(key + "-open", `/api/v1/tasks/${t.id}`, "PATCH", { status: "todo" }, current.version);
    }
    for (let i = 0; i < children.length; i++) {
      const child = await once(key + "-child-" + i, "/api/v1/tasks", "POST", {
        projectId: project.id,
        parentId: t.id,
        title: children[i],
        startDate,
        dueDate,
        assigneeIds: [me.id],
      });
      if (status === "done")
        await once(
          key + "-child-done-" + i,
          `/api/v1/tasks/${child.id}`,
          "PATCH",
          { status: "done" },
          child.version,
        );
    }
    for (let i = 0; i < 2; i++) {
      const current = await api(`/api/v1/tasks/${t.id}`);
      const structure = await once(
        key + "-check-" + i,
        `/api/v1/tasks/${t.id}/checklist`,
        "POST",
        {
          action: "add",
          text: i === 0 ? "Проверить основной сценарий" : "Зафиксировать результат и ограничения",
          assigneeId: me.id,
          dueDate,
        },
        current.version,
      );
      if (status === "done") {
        const item = structure.checklist.find(
          (x) =>
            x.text === (i === 0 ? "Проверить основной сценарий" : "Зафиксировать результат и ограничения"),
        );
        const live = await api(`/api/v1/tasks/${t.id}`);
        await once(
          key + "-check-done-" + i,
          `/api/v1/tasks/${t.id}/checklist`,
          "POST",
          { action: "update", itemId: item.id, done: true },
          live.version,
        );
      }
    }
    if (status !== "todo") {
      const live = await api(`/api/v1/tasks/${t.id}`);
      await once(key + "-status", `/api/v1/tasks/${t.id}`, "PATCH", { status }, live.version);
    }
  }
  const detailBoard = await once("detail-board", `/api/v1/projects/${project.id}/board-commands`, "POST", {
    action: "createBoard",
    name: "Подзадачи",
  });
  const detailColumns = await api(`/api/v1/boards/${detailBoard.boardId}/columns`);
  for (const [key, entry] of Object.entries(state.commands).filter(([key]) => /-child-\d+$/.test(key))) {
    if (!entry.result) continue;
    const t = await api(`/api/v1/tasks/${entry.result.id}`);
    if (t.boardId !== detailBoard.boardId) {
      const src = await api(`/api/v1/boards/${t.boardId}`),
        dst = await api(`/api/v1/boards/${detailBoard.boardId}`);
      await once(
        key + "-placement",
        `/api/v1/tasks/${t.id}/placement`,
        "POST",
        {
          sourceColumnId: t.columnId,
          columnId: detailColumns.find((x) => x.state === t.status).id,
          beforeId: null,
        },
        t.version,
        { sourceBoardVersion: src.board.version, destinationBoardVersion: dst.board.version },
      );
    }
  }
  const dc = await api(`/api/v1/boards/${secondary.boardId}/columns`);
  for (const [key, title, status, dueDate] of [
    ["login-design", "Привести вход к фирменному стилю", "doing", "2026-10-12"],
    ["contrast-design", "Проверить контраст, фокус и состояния интерфейса", "todo", "2026-10-13"],
    ["mobile-design", "Пройти мобильные сценарии задач и планирования", "todo", "2026-10-13"],
  ]) {
    const t = await once(key, "/api/v1/tasks", "POST", {
      projectId: project.id,
      boardId: secondary.boardId,
      columnId: dc.find((x) => x.state === status).id,
      title,
      priority: "high",
      type: "feature",
      startDate: "2026-10-11",
      dueDate,
      assigneeIds: [me.id],
      description: doc([
        "Демонстрационная задача дизайна ПОЛКИ; дата плановая.",
        "Проверить desktop/mobile, видимый focus и отсутствие обрезанных элементов.",
      ]),
    });
    for (let i = 0; i < 2; i++) {
      const live = await api(`/api/v1/tasks/${t.id}`);
      await once(
        key + "-check-" + i,
        `/api/v1/tasks/${t.id}/checklist`,
        "POST",
        {
          action: "add",
          text: i === 0 ? "Сверить с утверждённым концептом" : "Проверить в мобильном браузере",
          dueDate,
        },
        live.version,
      );
    }
  }
  for (const [a, z] of [
    ["design", "rules"],
    ["rules", "export"],
    ["export", "search"],
    ["search", "release"],
  ]) {
    const from = state.commands[a].result,
      to = state.commands[z].result,
      live = await api(`/api/v1/tasks/${from.id}`);
    await once(
      "fs-" + a,
      `/api/v1/tasks/${from.id}/links`,
      "POST",
      { action: "add", kind: "blocks", targetId: to.id },
      live.version,
    );
  }
  const summary = {
    projectId: project.id,
    boardId: board.id,
    designBoardId: secondary.boardId,
    parents: plans.length,
    designTasks: 3,
    detailBoardId: detailBoard.boardId,
    subtasks: plans.reduce((n, x) => n + x[6].length, 0),
    checklistItems: plans.length * 2 + 6,
    dependencies: 4,
    taskKey: state.commands.design.result.key,
  };
  state.summary = summary;
  persist();
  console.log("CREATED/RESUMED Alice example: " + JSON.stringify(summary));
  await p.reload();
  await p.getByTestId("working-shell").waitFor();
  await p.locator(".project-nav").getByRole("button", { name: project.name, exact: true }).click();
  await p.locator(".shell-board").waitFor();
  await p.screenshot({ path: root + "/before-board.png" });
  await p.goto(origin + "/?task=" + encodeURIComponent(summary.taskKey));
  await p.getByTestId("task-card-panel").waitFor();
  await p.getByRole("textbox", { name: "Описание задачи" }).waitFor();
  await p.screenshot({ path: root + "/before-task.png" });
  await p.getByRole("button", { name: "Закрыть задачу", exact: true }).click();
  for (const [name, selector] of [
    ["Календарь", ".calendar-workspace"],
    ["Гантт", ".gantt-workspace"],
  ]) {
    await p.getByRole("button", { name, exact: true }).click();
    await p.locator(selector).waitFor();
    await p
      .locator(name === "Календарь" ? ".calendar-task" : ".gantt-row")
      .first()
      .waitFor();
    await p.screenshot({ path: root + "/before-" + (name === "Календарь" ? "calendar" : "gantt") + ".png" });
  }
} finally {
  await b.close();
}
