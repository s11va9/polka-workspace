import type { Page } from "@playwright/test";

export async function usePageAction(page: Page, name: string) {
  const action = page.getByRole("button", { name, exact: true });
  if (!(await action.isVisible())) await page.getByLabel("Действия со страницей", { exact: true }).click();
  await action.click();
}
