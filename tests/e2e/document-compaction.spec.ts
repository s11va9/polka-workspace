import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import * as Y from "yjs";
import { pool, transaction } from "@polka/db";
import { compactDocument } from "@polka/document-storage";
import { signIn } from "../sign-in.js";
import {
  token,
  collab,
  waitFor,
  durable,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  insertDocumentProbe,
} from "../helpers.js";
// This module uses the worker-wide application pool through transaction().
// Closing it here also disables the fixtures of subsequent Playwright files.
test("browser keeps offline draft, merges a current writer after checkpoint and reloads durable content", async ({
  page,
  context,
}) => {
  let id: string | null = null,
    writer: ReturnType<typeof collab> | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название страницы").fill("Offline checkpoint fixture");
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const content = page.getByRole("textbox", { name: "Содержимое документа" }),
      saved = page.locator(".save-status");
    await expect(content).toBeVisible();
    id = new URL(page.url()).searchParams.get("page");
    if (!id) throw new Error("Page missing");
    await content.fill("prefix решение suffix");
    await expect(saved).toHaveText("Сохранено");
    const checkpoint = await transaction((c) => compactDocument(c, id!, { minUpdates: 1, minBytes: 0 }));
    expect(checkpoint!.pruned).toBeGreaterThan(0);
    await page.reload();
    await expect(content).toContainText("prefix решение suffix");
    await expect(saved).toHaveText("Сохранено");
    writer = collab(await token(), id);
    await waitFor(async () => writer!.provider.isSynced);
    await context.setOffline(true);
    await content.click();
    await content.press("End");
    await page.keyboard.type(" browser-offline");
    await expect(saved).not.toHaveText("Сохранено");
    await page.getByRole("button", { name: "Моя работа", exact: true }).click();
    const protect = page.getByRole("dialog", { name: "В документе есть несохранённые изменения" });
    await expect(protect).toBeVisible();
    await protect.getByRole("button", { name: "Остаться в документе", exact: true }).click();
    await expect(content).toContainText("browser-offline");
    const remote = (writer.document.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
    remote.insert(0, "online: ");
    await waitFor(async () => !writer!.provider.hasUnsyncedChanges);
    await durable(writer.provider);
    const cut = await transaction((c) => compactDocument(c, id!, { minUpdates: 1, minBytes: 0 }));
    expect(BigInt(cut!.seq)).toBeGreaterThan(BigInt(checkpoint!.seq));
    await context.setOffline(false);
    await expect(content).toContainText("online: ", { timeout: 20000 });
    await expect(content).toContainText("browser-offline");
    await expect(saved).toHaveText("Сохранено");
    await page.reload();
    await expect(content).toContainText("online: prefix решение suffix browser-offline");
    await expect(saved).toHaveText("Сохранено");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F025-compaction-mobile.png", fullPage: true });
  } finally {
    await context.setOffline(false);
    writer?.close();
    await page.goto("about:blank").catch(() => {});
    if (id) {
      await pool.query("DELETE FROM personal_items WHERE kind='page' AND target_id=$1", [id]);
      await pool.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await pool.query("DELETE FROM document_checkpoints WHERE page_id=$1", [id]);
      await pool.query("DELETE FROM pages WHERE id=$1 AND owner_id=$2", [id, FIXTURES.alice]);
    }
  }
});

test("revoked offline editor keeps its unconfirmed text locally, stops editing and downloads it without publishing", async ({
  page,
  context,
}) => {
  test.setTimeout(100000);
  let id: string | null = null;
  try {
    await page.goto("/");

    await signIn(page, "alice");
    await page.getByRole("button", { name: "База знаний", exact: true }).click();
    await page.getByRole("button", { name: "Новая страница", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название страницы").fill("Revoked local draft fixture");
    await dialog.getByRole("button", { name: "Создать страницу", exact: true }).click();
    const content = page.getByRole("textbox", { name: "Содержимое документа" }),
      saved = page.locator(".save-status");
    await expect(content).toBeVisible();
    id = new URL(page.url()).searchParams.get("page");
    if (!id) throw new Error("Page missing");
    await content.fill("confirmed original");
    await expect(saved).toHaveText("Сохранено");
    await context.setOffline(true);
    await content.click();
    await content.press("End");
    await page.keyboard.type(" pending-local-only");
    await expect(page.getByRole("button", { name: "Скачать текст из вкладки" })).toBeVisible();
    const count = (
      await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [id])
    ).rows[0].n;
    // Fixture-only scope change, followed by the same transactional invalidation as the page port.
    await transaction(async (c) => {
      await c.query("UPDATE pages SET owner_id=$2 WHERE id=$1", [id, FIXTURES.bob]);
      await c.query("SELECT pg_notify('polka_page_scope_changed',$1)", [JSON.stringify([id])]);
    });
    await context.setOffline(false);
    const recovery = page.getByRole("button", { name: "Скачать черновик" });
    await expect(recovery).toBeVisible({ timeout: 30000 });
    await expect(content).toHaveCount(0);
    for (let poll = 0; poll < 2; poll++) {
      await page.waitForResponse(
        (response) => response.url().endsWith("/pages/" + id) && [403, 404].includes(response.status()),
        { timeout: 25000 },
      );
      await expect(recovery).toBeVisible();
    }
    await expect(page.getByRole("button", { name: "Вставить блок" })).toHaveCount(0);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM document_updates WHERE document_id=$1", [id])).rows[0]
        .n,
    ).toBe(count);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      recovery.click({ timeout: 10000 }),
    ]);
    const file = await download.path();
    if (!file) throw new Error("Draft download missing");
    const draft = await readFile(file, "utf8");
    expect(draft).toContain("pending-local-only");
    expect(draft).not.toContain("confirmed original");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: ".local/evidence/F025-revoked-mobile.png", fullPage: true });
  } finally {
    if (!page.isClosed()) await context.setOffline(false).catch(() => {});
    await page.goto("about:blank").catch(() => {});
    if (id) {
      await pool.query("DELETE FROM personal_items WHERE kind='page' AND target_id=$1", [id]);
      await pool.query("DELETE FROM document_updates WHERE document_id=$1", [id]);
      await pool.query("DELETE FROM document_checkpoints WHERE page_id=$1", [id]);
      await pool.query("DELETE FROM pages WHERE id=$1", [id]);
    }
  }
});

test("a current viewer reads the document without an editable surface or block actions", async ({ page }) => {
  const f = await scratchProject([[FIXTURES.alice, "member", { denied: ["edit_fields"] }]]);
  const doc = new Y.Doc();
  insertDocumentProbe(doc, "readonly document fixture");
  try {
    const data = Buffer.from(Y.encodeStateAsUpdate(doc));
    await pool.query("INSERT INTO document_updates(document_id,data,checksum) VALUES($1,$2,$3)", [
      f.pageId,
      data,
      createHash("sha256").update(data).digest("hex"),
    ]);
    await page.goto("/");

    await signIn(page, "alice");
    await expect(page.getByRole("button", { name: "База знаний", exact: true })).toBeVisible();
    await page.goto("/?page=" + f.pageId);
    const content = page.getByRole("textbox", { name: "Содержимое документа" });
    await expect(content).toContainText("readonly document fixture");
    await expect(content).toHaveAttribute("contenteditable", "false");
    await expect(page.getByRole("button", { name: "Вставить блок" })).toHaveCount(0);
    await expect(page.locator(".save-status")).toHaveText("Сохранено");
  } finally {
    await page.goto("about:blank").catch(() => {});
    doc.destroy();
    await dropScratchProject(f.projectId);
  }
});
