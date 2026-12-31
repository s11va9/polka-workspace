import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { TaskCardSchema } from "@polka/contracts";
import { token, request, command, scratchProject, dropScratchProject, FIXTURES } from "../helpers.js";
import { signIn } from "../sign-in.js";
const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
test.afterAll(() => db.end());
test("task attachment UI uploads real multipart, shows actual scanner verdict and downloads a clean file", async ({
  page,
}) => {
  test.setTimeout(180000);
  const p = await scratchProject([[FIXTURES.alice, "manager"]], undefined, db),
    jwt = await token();
  try {
    await db.query("UPDATE projects SET name='Продукт' WHERE id=$1", [p.projectId]);
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: p.projectId, title: "Дизайн главной страницы" }),
        )
      ).json(),
    );
    await page.goto("/?task=" + task.key);

    await signIn(page, "alice");
    const region = page.getByRole("region", { name: "Вложения" });
    await expect(region).toBeVisible();
    const bytes = Buffer.from("Материалы для дизайн-команды\n");
    await region
      .getByLabel("Файл для задачи")
      .setInputFiles({ name: "materials.txt", mimeType: "text/plain", buffer: bytes });
    await expect(region.getByText("materials.txt", { exact: true })).toBeVisible();
    await expect(region.getByRole("button", { name: "Скачать materials.txt" })).toBeVisible({
      timeout: 55000,
    });
    const pendingDownload = page.waitForEvent("download");
    await region.getByRole("button", { name: "Скачать materials.txt" }).click();
    const download = await pendingDownload;
    expect(download.suggestedFilename()).toBe("materials.txt");
    expect(await download.failure()).toBeNull();
    const eicar = Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    await expect(region.getByRole("button", { name: "Добавить файл" })).toBeEnabled();
    await region
      .getByLabel("Файл для задачи")
      .setInputFiles({ name: "eicar-test.txt", mimeType: "text/plain", buffer: eicar });
    await expect(region.getByText("Обнаружена угроза")).toBeVisible({ timeout: 55000 });
    await expect(region.getByRole("button", { name: "Скачать eicar-test.txt" })).toHaveCount(0);
    await page.screenshot({ path: ".local/evidence/F020-attachments-desktop.png", fullPage: true });
    await region.getByRole("button", { name: "Удалить materials.txt" }).click();
    await region.getByRole("button", { name: "Отмена", exact: true }).click();
    await expect(region.getByRole("button", { name: "Скачать materials.txt" })).toBeVisible();
    await region.getByRole("button", { name: "Удалить materials.txt" }).click();
    await region.getByRole("button", { name: "Подтвердить удаление" }).click();
    await expect(region.getByText("materials.txt", { exact: true })).toHaveCount(0, { timeout: 55000 });
  } finally {
    // The worker owns private byte cleanup; mark this test's remaining files and wait for it.
    await db.query(
      "UPDATE uploads SET state='deleting',lease_token=NULL,lease_until=NULL,retry_at=NULL WHERE project_id=$1 AND state NOT IN ('deleted','aborted')",
      [p.projectId],
    );
    // Retain project only if cleanup hasn't finished; never leave an object without its manifest.
    const left = await db.query(
      "SELECT 1 FROM uploads WHERE project_id=$1 AND state NOT IN ('deleted','aborted')",
      [p.projectId],
    );
    if (!left.rowCount) await dropScratchProject(p.projectId, db);
  }
});
