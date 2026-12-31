import { test, expect, type Page } from "@playwright/test";

async function openBoardMenu(page: Page) {
  await page.mouse.move(10, 10);
  await expect(page.getByRole("menu", { name: /^Доска - / })).not.toBeVisible();
  await page.getByTestId("concept-board-tab").hover();
  await expect(page.getByRole("menu", { name: /^Доска - / })).toBeVisible();
}
async function manageBoards(page: Page) {
  await openBoardMenu(page);
  await page.getByRole("menuitem", { name: "Управление досками", exact: true }).click();
}
async function selectBoard(page: Page, name: string) {
  await openBoardMenu(page);
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  await expect(page.getByTestId("concept-board-tab")).toHaveText(`Доска - ${name}`);
}

test("concept keeps task identity across views and changes only synthetic local data", async ({ page }) => {
  const backendRequests: string[] = [];
  page.on("request", (request) => {
    if (["3000", "1234", "8180", "8333"].includes(new URL(request.url()).port))
      backendRequests.push(request.method());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/concept");
  await expect(page.getByRole("heading", { name: "Продукт", exact: true })).toBeVisible();
  await page
    .getByRole("button", {
      name: "Открыть задачу: Дизайн главной страницы",
      exact: true,
    })
    .click();
  const drawer = page.getByTestId("concept-drawer");
  await expect(drawer.getByRole("heading", { name: "Дизайн главной страницы" })).toBeVisible();
  await drawer.getByRole("checkbox", { name: "Согласовать с командой" }).check();
  await expect(drawer.getByRole("heading", { name: "Чек-лист" })).toContainText("3/4");
  await drawer.getByRole("combobox", { name: "Статус открытой задачи" }).selectOption("review");
  await expect(
    page
      .getByRole("region", { name: "Колонка На проверке" })
      .getByRole("button", { name: "Открыть задачу: Дизайн главной страницы" }),
  ).toBeVisible();
  await drawer.getByRole("textbox", { name: "Сообщение в обсуждении задачи" }).fill("Черновик команды");
  await page.getByRole("button", { name: "Открыть задачу: API для команды" }).click();
  await expect(drawer.getByRole("textbox", { name: "Сообщение в обсуждении задачи" })).toHaveValue("");
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы" }).click();
  await expect(drawer.getByRole("textbox", { name: "Сообщение в обсуждении задачи" })).toHaveValue(
    "Черновик команды",
  );
  await drawer.getByRole("button", { name: "Отправить сообщение в макете" }).click();
  await expect(drawer.getByText("Черновик команды", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Список", exact: true }).click();
  const row = page.getByRole("row").filter({ hasText: "Дизайн главной страницы" });
  await expect(row.getByRole("combobox")).toHaveValue("review");
  await row.getByRole("combobox").selectOption("doing");
  await expect(drawer.getByRole("combobox", { name: "Статус открытой задачи" })).toHaveValue("doing");
  await page.getByRole("button", { name: "Календарь", exact: true }).click();
  await page.getByRole("button", { name: "Дизайн главной страницы", exact: true }).click();
  await expect(drawer.getByRole("heading", { name: "Дизайн главной страницы" })).toBeVisible();
  await page.getByRole("button", { name: /^Доска - / }).click();
  await page.getByRole("combobox", { name: "Фильтр по приоритету" }).selectOption("high");
  await expect(page.getByTestId("concept-card")).toHaveCount(4);
  await page.getByRole("button", { name: "Сбросить", exact: true }).click();
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("textbox", { name: "Название или номер задачи" }).fill("интеграцию");
  await page.locator(".pc-saved-filters summary").click();
  await expect(page.getByTestId("concept-card")).toHaveCount(1);
  await expect(
    page.getByRole("button", {
      name: "Открыть задачу: Добавить интеграцию с Notion",
    }),
  ).toBeVisible();
  expect(backendRequests).toEqual([]);
});

test("concept creation, keyboard status control and responsive layout", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/concept");
  await expect(page.getByTestId("concept-drawer")).not.toBeVisible();
  await page.getByRole("button", { name: "Новая задача", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Новая задача" });
  await dialog.getByRole("textbox", { name: "Название задачи в макете" }).fill("Собрать обратную связь");
  await dialog.getByRole("combobox", { name: "Колонка новой задачи" }).selectOption("doing");
  await dialog.getByRole("button", { name: "Создать задачу", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Колонка В работе" })
      .getByRole("button", { name: "Открыть задачу: Собрать обратную связь" }),
  ).toBeVisible();
  const status = page.getByRole("combobox", { name: "Статус открытой задачи" });
  await status.focus();
  await status.press("End");
  await status.press("Enter");
  await expect(status).toHaveValue("done");
  await status.press("Tab");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("concept-drawer")).not.toBeVisible();
  const fresh = page
    .getByTestId("concept-card")
    .filter({ has: page.getByRole("button", { name: "Открыть задачу: Собрать обратную связь" }) });
  await fresh.getByRole("button", { name: "Чек-лист: Собрать обратную связь" }).click();
  await expect(fresh).toContainText("В чек-листе пока нет пунктов.");
  await expect(fresh.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByTestId("concept-drawer")).not.toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("textbox", { name: "Глобальный поиск в макете" })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  const size = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(size.document).toBeLessThanOrEqual(size.viewport);
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы" }).click();
  await expect(page.getByTestId("concept-drawer")).toBeVisible();
  await page.screenshot({ animations: "disabled", path: ".local/evidence/concept-mobile.png" });
});

test("target interface visual evidence and project context navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/concept");
  await page
    .getByRole("button", {
      name: "Открыть задачу: Дизайн главной страницы",
      exact: true,
    })
    .click();
  await expect(
    page.getByTestId("concept-drawer").getByRole("heading", { name: "Дизайн главной страницы" }),
  ).toBeVisible();
  await page.screenshot({ animations: "disabled", path: ".local/evidence/target-interface.png" });
  await page.getByRole("button", { name: "Документы", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Работа, которая складывается." })).toBeVisible();
  await page.getByRole("textbox", { name: "Черновик цели продукта" }).fill("Контекст рядом с работой.");
  await page.getByRole("button", { name: "Дизайн главной страницы", exact: true }).click();
  await expect(page.getByTestId("concept-drawer")).toBeVisible();
  await page.getByRole("button", { name: "Обзор", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Как движется работа" })).toBeVisible();
  await page.getByRole("button", { name: "Открыть входящие" }).click();
  await expect(page.getByRole("heading", { name: "Важное для вас" })).toBeVisible();
  await page.getByRole("button", { name: /Максим ответил в обсуждении/ }).click();
  await expect(
    page.getByTestId("concept-drawer").getByRole("heading", { name: "Дизайн главной страницы" }),
  ).toBeVisible();
});

test("concept drag alternative, appearance preferences and standalone deep link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/concept?task=PLK-158");
  await expect(
    page.getByTestId("concept-drawer").getByRole("heading", { name: "Библиотека компонентов" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await page
    .getByRole("button", { name: "Открыть задачу: Библиотека компонентов" })
    .dragTo(page.getByRole("region", { name: "Колонка На проверке" }));
  await expect(
    page
      .getByRole("region", { name: "Колонка На проверке" })
      .getByRole("button", { name: "Открыть задачу: Библиотека компонентов" }),
  ).toBeVisible();
  await page.getByLabel("Настройки внешнего вида").click();
  await page.getByRole("button", { name: "Тёмная тема" }).click();
  await expect(page.locator(".polka-concept")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Свободная плотность" }).click();
  await expect(page.locator(".polka-concept")).toHaveAttribute("data-density", "comfortable");
  await page.getByRole("button", { name: "Свернуть навигацию" }).click();
  await expect(page.locator(".polka-concept")).toHaveAttribute("data-collapsed", "true");
});

test("one checklist counter discloses the same items and state on board, list and task details", async ({
  page,
}) => {
  const backend: string[] = [];
  page.on("request", (r) => {
    if (/^\/(api|collab|realms)\//.test(new URL(r.url()).pathname)) backend.push(r.url());
  });
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/concept");
  const card = page.getByTestId("concept-card").filter({
    has: page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }),
  });
  const count = page.getByRole("button", { name: "Чек-лист: Дизайн главной страницы", exact: true });
  const listName = "Пункты чек-листа: Дизайн главной страницы";
  const drawer = page.getByTestId("concept-drawer");
  await expect(card.locator(".pc-checklist-summary")).toHaveCount(1);
  await expect(card.locator(".pc-card-count")).toHaveCount(0);
  await expect(count).toHaveText("2/4");
  await count.focus();
  await count.press("Enter");
  await expect(count).toHaveAttribute("aria-expanded", "true");
  await expect(drawer).not.toBeVisible();
  await expect(card.getByRole("list", { name: listName }).getByRole("listitem")).toHaveCount(4);
  await expect(card).toContainText("Подобрать референсы");
  await expect(card).not.toContainText("Собрать референсы");
  await card.getByRole("checkbox", { name: "Согласовать с командой", exact: true }).check();
  await expect(count).toHaveText("3/4");
  await card.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
  await expect(drawer.getByRole("checkbox", { name: "Согласовать с командой", exact: true })).toBeChecked();
  expect(await card.getByRole("list", { name: listName }).getByRole("listitem").allTextContents()).toEqual(
    await drawer.getByRole("list", { name: listName }).getByRole("listitem").allTextContents(),
  );
  await drawer.getByRole("checkbox", { name: "Подготовить результат", exact: true }).check();
  await expect(card.getByRole("checkbox", { name: "Подготовить результат", exact: true })).toBeChecked();
  await expect(count).toHaveText("4/4");
  await card.getByRole("checkbox", { name: "Подобрать референсы", exact: true }).uncheck();
  await expect(drawer.getByRole("checkbox", { name: "Подобрать референсы", exact: true })).not.toBeChecked();
  await expect(drawer.getByRole("heading", { name: "Чек-лист" })).toContainText("3/4");
  await expect(
    page.getByRole("region", { name: "Колонка В работе" }).getByRole("progressbar"),
  ).toHaveAttribute("value", "33");
  // Real child-task fixtures remain separate from checklist items and completion.
  const subtasks = drawer.getByRole("region", { name: "Подзадачи открытой задачи" });
  await expect(subtasks.getByRole("heading", { name: "Подзадачи" })).toContainText("2/4");
  // Subtasks are not tasks in the mock-up yet, so they carry no PLK-* number (review r3 P2-6).
  await expect(subtasks).not.toContainText("PLK-201");
  await expect(subtasks).toContainText("Собрать референсы");
  await page.screenshot({
    animations: "disabled",
    path: ".local/evidence/checklist-consistency-desktop.png",
  });
  await page.getByRole("button", { name: "Список", exact: true }).click();
  const expanded = page
    .locator(".pc-checklist-row")
    .filter({ has: page.getByRole("list", { name: listName }) });
  await expect(expanded.getByRole("checkbox", { name: "Подготовить результат", exact: true })).toBeChecked();
  await count.focus();
  await count.press("Space");
  await expect(count).toHaveAttribute("aria-expanded", "false");
  await expect(expanded).toHaveCount(0);
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await page.getByRole("button", { name: /^Доска - / }).click();
  await page.getByRole("button", { name: "Новая колонка", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Новая колонка" });
  await dialog.getByRole("textbox", { name: "Название колонки" }).fill("Уточнение");
  await dialog.getByRole("button", { name: "Создать колонку" }).click();
  await page.getByRole("button", { name: /^Маркетинг\s/ }).click();
  await expect(page.getByRole("region", { name: "Колонка Уточнение" })).toHaveCount(0);
  await page
    .getByRole("button", { name: /^Продукт\s/ })
    .first()
    .click();
  await expect(page.getByRole("region", { name: "Колонка Уточнение" })).toBeVisible();
  await count.click();
  await expect(card.getByRole("checkbox", { name: "Подготовить результат", exact: true })).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const target = await count.boundingBox();
  expect(target?.width).toBeGreaterThanOrEqual(44);
  expect(target?.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ animations: "disabled", path: ".local/evidence/checklist-consistency-mobile.png" });
  expect(backend).toEqual([]);
});

test("owner revision makes global search, favorites, saved filters and quick mentions usable", async ({
  page,
}) => {
  const backend: string[] = [];
  page.on("request", (r) => {
    if (/^\/(api|collab|realms)\//.test(new URL(r.url()).pathname)) backend.push(r.url());
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/concept");
  await expect(page.getByTestId("concept-drawer")).not.toBeVisible();
  await expect(page.locator(".pc-project-nav button[aria-current='page']")).toContainText("Продукт");
  await page
    .getByRole("button", {
      name: "Поиск задач, документов и людей",
      exact: true,
    })
    .click();
  const search = page.getByRole("dialog", { name: "Поиск по полке" });
  await search.getByRole("textbox", { name: "Глобальный поиск в макете" }).fill("Нагрузочный");
  await search.getByRole("button", { name: /Нагрузочный профиль/ }).click();
  await expect(page.getByRole("heading", { name: "Разработка", exact: true })).toBeVisible();
  await expect(
    page.getByTestId("concept-drawer").getByRole("heading", { name: "Нагрузочный профиль" }),
  ).toBeVisible();
  await page.keyboard.press("Control+k");
  await search.getByRole("textbox", { name: "Глобальный поиск в макете" }).fill("Стратегия");
  await search.getByRole("button", { name: "Документы", exact: true }).click();
  await search.getByRole("button", { name: /Стратегия продукта/ }).click();
  await expect(page.getByRole("heading", { name: "Работа, которая складывается." })).toBeVisible();
  await page.keyboard.press("Control+k");
  await search.getByRole("textbox", { name: "Глобальный поиск в макете" }).fill("Антон");
  await search.getByRole("button", { name: "Люди", exact: true }).click();
  await search.getByRole("button", { name: /Антон Белов/ }).click();
  await expect(page.locator(".pc-team-view")).toBeVisible();
  await page.getByRole("button", { name: /^Избранное/ }).click();
  await expect(page.getByRole("heading", { name: "Избранное", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Открыть задачу: Библиотека компонентов",
    }),
  ).toBeVisible();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Продукт\s/ })
    .click();
  const doing = page.getByRole("region", { name: "Колонка В работе" });
  const progress = doing.getByRole("progressbar", {
    name: "Прогресс чек-листов: В работе",
  });
  await expect(progress).toHaveAttribute("value", "25");
  await page.getByRole("combobox", { name: "Фильтр по приоритету" }).selectOption("high");
  await expect(page.getByLabel("Активные фильтры")).toContainText("Высокий");
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("textbox", { name: "Название набора фильтров" }).fill("Важное");
  await page.getByRole("button", { name: "Сохранить набор" }).click();
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("button", { name: "Сбросить", exact: true }).click();
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("button", { name: "Важное", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Фильтр по приоритету" })).toHaveValue("high");
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("button", { name: "Сбросить", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Упомянуть Алина Морозова в задаче: Дизайн главной страницы",
    })
    .click();
  const message = page.getByRole("textbox", {
    name: "Сообщение в обсуждении задачи",
  });
  await expect(message).toHaveValue("@Алина Морозова ");
  await expect(message).toBeFocused();
  await page.getByTestId("concept-drawer").getByRole("checkbox", { name: "Согласовать с командой" }).check();
  await expect(progress).toHaveAttribute("value", "33");
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Маркетинг\s/ })
    .click();
  await page.locator(".pc-saved-filters summary").click();
  await expect(page.getByRole("button", { name: "Важное", exact: true })).toHaveCount(0);
  await page.locator(".pc-saved-filters summary").click();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Продукт\s/ })
    .click();
  await expect(page.locator(".pc-toast")).not.toBeVisible();
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r2-desktop.png" });
  await page.getByRole("button", { name: "Свернуть навигацию" }).click();
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r2-collapsed.png" });
  await page.getByRole("button", { name: "Проект Маркетинг в меню" }).click();
  await expect(page.getByRole("heading", { name: "Маркетинг", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Проект Продукт в меню" }).click();
  await page.getByRole("button", { name: "Развернуть навигацию" }).click();
  await page.locator(".pc-saved-filters summary").click();
  await page.getByRole("button", { name: "Удалить набор: Важное" }).click();
  await expect(page.getByRole("button", { name: "Важное", exact: true })).toHaveCount(0);
  await page.locator(".pc-saved-filters summary").click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r2-mobile.png" });
  await page.getByRole("button", { name: "Открыть навигацию", exact: true }).click();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Дизайн\s/ })
    .click();
  await expect(page.getByRole("heading", { name: "Дизайн", exact: true })).toBeVisible();
  await expect(page.locator(".polka-concept")).toHaveAttribute("data-mobile-menu", "false");
  await page.getByRole("button", { name: "Открыть навигацию", exact: true }).click();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Продукт\s/ })
    .click();
  await doing.getByRole("button", { name: "Добавить задачу", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Новая задача" });
  await expect(dialog.getByRole("combobox", { name: "Колонка новой задачи" })).toHaveValue("doing");
  await page.getByRole("button", { name: "Закрыть создание задачи" }).click();
  expect(backend).toEqual([]);
});

test("multiple boards preserve task identity, drafts and board-scoped columns through archive", async ({
  page,
}) => {
  const backend: string[] = [];
  page.on("request", (r) => {
    if (/^\/(api|collab|realms)\//.test(new URL(r.url()).pathname)) backend.push(r.url());
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/concept");
  const picker = page.getByTestId("concept-board-tab");
  await expect(picker).toHaveAttribute("data-board-id", "product-main");
  await openBoardMenu(page);
  await expect(page.getByRole("menuitemradio")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".pc-project-header > div > p")).toHaveCount(0);
  await manageBoards(page);
  const manager = page.getByRole("dialog", { name: "Доски проекта «Продукт»" });
  await expect(manager).toBeVisible();
  await manager.getByRole("textbox", { name: "Название новой доски" }).fill(" ОСНОВНАЯ ");
  await manager.getByRole("button", { name: "Создать доску", exact: true }).click();
  await expect(manager.getByRole("alert")).toContainText("Доска с таким названием уже есть");
  await manager.getByRole("textbox", { name: "Название новой доски" }).fill("Поддержка");
  await manager.getByRole("button", { name: "Создать доску", exact: true }).click();
  await expect(manager).not.toBeVisible();
  const support = (await picker.getAttribute("data-board-id"))!;
  await expect(page.getByTestId("concept-card")).toHaveCount(0);
  await page.getByRole("button", { name: "Новая колонка", exact: true }).click();
  const columns = page.getByRole("dialog", { name: "Новая колонка" });
  await columns.getByRole("textbox", { name: "Название колонки" }).fill("Ожидает ответа");
  await columns.getByRole("button", { name: "Создать колонку" }).click();
  await selectBoard(page, "Основная");
  await expect(page.getByRole("region", { name: "Колонка Ожидает ответа" })).toHaveCount(0);
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
  const drawer = page.getByTestId("concept-drawer");
  await drawer
    .getByRole("textbox", { name: "Сообщение в обсуждении задачи" })
    .fill("Черновик остаётся у PLK-142");
  await drawer.getByRole("combobox", { name: "Доска открытой задачи" }).selectOption(support);
  await expect(picker).toHaveAttribute("data-board-id", support);
  await expect(page.getByTestId("concept-card")).toHaveCount(1);
  await expect(page.getByTestId("concept-card")).toHaveAttribute("data-task-id", "PLK-142");
  await expect(drawer.getByRole("textbox", { name: "Сообщение в обсуждении задачи" })).toHaveValue(
    "Черновик остаётся у PLK-142",
  );
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await manageBoards(page);
  await manager.getByRole("button", { name: "Переименовать доску: Поддержка" }).click();
  await manager.getByRole("textbox", { name: "Новое название доски" }).fill("Обращения");
  await manager.getByRole("button", { name: "Сохранить название", exact: true }).click();
  await manager.getByRole("button", { name: "Выше: Обращения" }).click();
  await manager.getByRole("button", { name: "Архивировать доску: Обращения" }).click();
  await manager.getByRole("button", { name: "Подтвердить архивирование" }).click();
  await expect(manager.getByRole("button", { name: "Восстановить доску: Обращения" })).toBeVisible();
  await manager.getByRole("button", { name: "Закрыть управление досками" }).click();
  await openBoardMenu(page);
  await expect(page.getByRole("menuitemradio", { name: "Обращения" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await manageBoards(page);
  await manager.getByRole("button", { name: "Восстановить доску: Обращения" }).click();
  await manager.getByRole("button", { name: "Закрыть управление досками" }).click();
  await selectBoard(page, "Обращения");
  await expect(page.getByRole("region", { name: "Колонка Ожидает ответа" })).toBeVisible();
  await expect(page.getByTestId("concept-card")).toHaveAttribute("data-task-id", "PLK-142");
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
  await expect(drawer.getByRole("textbox", { name: "Сообщение в обсуждении задачи" })).toHaveValue(
    "Черновик остаётся у PLK-142",
  );
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Маркетинг\s/ })
    .click();
  await openBoardMenu(page);
  await expect(page.getByRole("menuitemradio")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await manageBoards(page);
  const marketing = page.getByRole("dialog", { name: "Доски проекта «Маркетинг»" });
  await expect(marketing.getByRole("button", { name: "Архивировать доску: Основная" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(marketing).not.toBeVisible();
  await expect(page.getByTestId("concept-board-tab")).toBeFocused();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Продукт\s/ })
    .click();
  await expect(picker).toHaveAttribute("data-board-id", support);
  expect(backend).toEqual([]);
});

test("revision three compact layout and shadcn board dialog visual evidence", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/concept");
  await expect(page.getByRole("button", { name: "Создать задачу", exact: true })).toHaveAttribute(
    "data-slot",
    "button",
  );
  await expect(page.locator(".pc-project-header > div > p")).toHaveCount(0);
  const size = await page.getByRole("region", { name: "Колонка Идеи" }).boundingBox();
  expect(size?.width).toBe(260);
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r3-desktop.png" });
  await manageBoards(page);
  const manager = page.getByRole("dialog", { name: "Доски проекта «Продукт»" });
  await expect(manager).toHaveAttribute("data-slot", "dialog-content");
  expect((await page.locator(".pc-sidebar").boundingBox())?.height).toBe(1000);
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r3-boards.png" });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await manageBoards(page);
  await manager.getByRole("textbox", { name: "Название новой доски" }).fill("Мобильная доска");
  await manager.getByRole("button", { name: "Создать доску", exact: true }).click();
  await expect(page.getByTestId("concept-board-tab")).toHaveText("Доска - Мобильная доска");
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r3-mobile.png" });
});

test("board tab opens on hover and keyboard, retains current name and does not consume task Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/concept");
  await expect(page.locator(".pc-board-selector")).toHaveCount(0);
  const tab = page.getByTestId("concept-board-tab");
  await expect(tab).toHaveText("Доска - Основная");
  await expect(page.getByTestId("concept-card").first()).not.toContainText(/PLK-/);
  await openBoardMenu(page);
  await expect(page.getByRole("menuitemradio", { name: "Основная", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(page.getByRole("menu", { name: /^Доска - / })).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  expect((await page.locator(".pc-sidebar").boundingBox())?.height).toBe(1000);
  await page.screenshot({ animations: "disabled", path: ".local/evidence/design-r3-board-menu.png" });
  await page.getByRole("menuitemradio", { name: "Релиз", exact: true }).click();
  await expect(tab).toHaveText("Доска - Релиз");
  await expect(page.getByTestId("concept-card")).toHaveCount(0);
  await tab.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menu", { name: /^Доска - / })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Основная", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(tab).toHaveText("Доска - Основная");
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
  await expect(page.getByTestId("concept-drawer").getByText(/PLK-142/)).toBeVisible();
  await tab.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: /^Доска - / })).not.toBeVisible();
  await expect(page.getByTestId("concept-drawer")).toBeVisible();
  await expect(tab).toBeFocused();
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await openBoardMenu(page);
  await page.mouse.move(10, 10);
  await expect(page.getByRole("menu", { name: /^Доска - / })).not.toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await tab.click();
  await page.getByRole("menuitemradio", { name: "Релиз", exact: true }).click();
  await expect(tab).toHaveText("Доска - Релиз");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("review r3 fixes: board-owned columns everywhere, menu closes, archived boards, labels and touch targets", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/concept");
  const tab = page.getByTestId("concept-board-tab");
  const mainNav = page.getByRole("navigation", { name: "Разделы макета" });
  // P2-4: the board tab is a menu button, not a pressed toggle.
  await expect(tab).not.toHaveAttribute("aria-pressed", /.*/);
  // P2-1: choosing a board closes the menu.
  await selectBoard(page, "Релиз");
  await expect(page.getByRole("menu", { name: /^Доска - / })).not.toBeVisible();
  // P2-5: the column dialog names the board it adds to.
  await page.getByRole("button", { name: "Новая колонка", exact: true }).click();
  const columnDialog = page.getByRole("dialog", { name: "Новая колонка" });
  await expect(columnDialog).toContainText("На доске «Релиз» проекта «Продукт»");
  await columnDialog.getByRole("textbox", { name: "Название колонки" }).fill("QA-релиз");
  await columnDialog.getByRole("button", { name: "Создать колонку" }).click();
  // P1-1: in My work a task of the main board cannot take a column of the release board ...
  await mainNav.getByRole("button", { name: /^Моя работа/ }).click();
  await expect(page.getByRole("region", { name: "Колонка QA-релиз · Релиз" })).toBeVisible();
  await page.getByRole("button", { name: "Открыть задачу: Экспорт в CSV", exact: true }).click();
  const drawer = page.getByTestId("concept-drawer");
  const options = await drawer
    .getByRole("combobox", { name: "Статус открытой задачи" })
    .locator("option")
    .allTextContents();
  expect(options).not.toContain("QA-релиз");
  expect(options.some((o) => o.includes("QA-релиз"))).toBe(false);
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  // ... and dragging it there is refused, so it stays on its own board.
  const card = page.locator('[data-task-id="PLK-150"] .pc-card-open');
  await card.dragTo(page.getByRole("region", { name: "Колонка QA-релиз · Релиз" }));
  await expect(page.getByRole("status").filter({ hasText: "другой доске" })).toBeVisible();
  await page
    .locator(".pc-project-nav")
    .getByRole("button", { name: /^Продукт\s/ })
    .click();
  await selectBoard(page, "Основная");
  await expect(page.locator('[data-task-id="PLK-150"]')).toHaveCount(1);
  // P2-3: an inbox entry about a task on an archived board offers to restore the board instead.
  await page.getByRole("button", { name: "Открыть задачу: Дизайн главной страницы", exact: true }).click();
  await drawer.getByRole("combobox", { name: "Доска открытой задачи" }).selectOption("product-release");
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  await manageBoards(page);
  const manager = page.getByRole("dialog", { name: "Доски проекта «Продукт»" });
  // P2-5: Russian plural forms in counters.
  await expect(manager.locator('[data-board-id="product-release"]')).toContainText("1 задача");
  await manager.getByRole("button", { name: "Архивировать доску: Релиз" }).click();
  await manager.getByRole("button", { name: "Подтвердить архивирование" }).click();
  await manager.getByRole("button", { name: "Закрыть управление досками" }).click();
  await mainNav.getByRole("button", { name: /^Входящие/ }).click();
  await page.getByRole("button", { name: /Максим ответил в обсуждении/ }).click();
  await expect(drawer).toHaveCount(0);
  const notice = page.locator(".pc-inbox-archived");
  await expect(notice).toContainText("доска в архиве");
  await notice.getByRole("button", { name: "Восстановить доску и открыть задачу" }).click();
  await expect(tab).toHaveText("Доска - Релиз");
  await expect(drawer.getByRole("combobox", { name: "Доска открытой задачи" })).toHaveValue(
    "product-release",
  );
  await page.getByRole("button", { name: "Закрыть детали задачи" }).click();
  // Checklist P2-1: aria-controls points only to a list that exists.
  await selectBoard(page, "Основная");
  const summary = page.getByRole("button", { name: "Чек-лист: Экспорт в CSV" }).first();
  await expect(summary).not.toHaveAttribute("aria-controls", /.*/);
  await summary.click();
  const controls = await summary.getAttribute("aria-controls");
  await expect(page.locator(`[id="${controls}"]`)).toHaveCount(1);
  // P2-2 and checklist P2-2: 44px touch targets on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const target of [
    page.locator(".pc-saved-filters summary").first(),
    page.locator(".pc-filter").first(),
    tab,
  ])
    expect((await target.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.getByRole("button", { name: "Открыть задачу: Экспорт в CSV", exact: true }).click();
  const status = page.getByTestId("concept-drawer").getByRole("combobox", { name: "Статус открытой задачи" });
  expect((await status.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
});
