import type { Page } from "@playwright/test";
export async function openProjectTools(page: Page, name: "Поля и стикеры" | "Архив и корзина") {
  await page.getByRole("button", { name: "Настройки проекта и задачи", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
