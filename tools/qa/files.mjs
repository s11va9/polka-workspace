// Authorized LAN smoke. Only a dedicated synthetic project is mutated; resume IDs contain no secrets.
import { chromium, expect } from "@playwright/test";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { qaOrigin } from "./origin.mjs";
const origin = qaOrigin();
const out = process.env.POLKA_QA_OUTPUT ?? "/workspace/.local/evidence";
const phase = process.env.POLKA_QA_PHASE ?? "normal";
if (!["normal", "outage", "verify"].includes(phase)) throw new Error("Unknown QA phase");
await mkdir(out, { recursive: true });
let state = {};
try {
  state = JSON.parse(await readFile(out + "/lan-state.json", "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}
const save = () => writeFile(out + "/lan-state.json", JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
const command = (payload, expectedVersion) => ({
  commandId: randomUUID(),
  ...(expectedVersion === undefined ? {} : { expectedVersion }),
  payload,
});
const browser = await chromium.launch();
const contexts = [];
async function login(username) {
  const c = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 960 } });
  contexts.push(c);
  const p = await c.newPage();
  p.setDefaultTimeout(20000);
  await p.goto(origin);
  await p.getByRole("button", { name: "Войти в ПОЛКУ" }).click();
  await p.locator("#username").fill(username);
  await p.locator("#password").fill(process.env.POLKA_DEMO_PASSWORD ?? "");
  await p.locator("#kc-login").click();
  await p.getByTestId("working-shell").waitFor();
  return p;
}
async function api(page, path, method = "GET", body) {
  return page.evaluate(
    async ({ path, method, body }) => {
      const entry = Object.keys(sessionStorage).find((k) => k.startsWith("oidc.user:"));
      if (!entry) throw new Error("Missing authorized session");
      const token = JSON.parse(sessionStorage.getItem(entry)).access_token;
      const r = await fetch(path, {
        method,
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = r.headers.get("content-type")?.includes("application/json") ? await r.json() : null;
      return { status: r.status, data };
    },
    { path, method, body },
  );
}
async function current(page, id) {
  const r = await api(page, "/api/v1/uploads/" + id);
  expect(r.status).toBe(200);
  return r.data;
}
async function files(page) {
  const r = await api(page, `/api/v1/uploads?projectId=${state.projectId}&taskId=${state.taskId}`);
  expect(r.status).toBe(200);
  return r.data.files;
}
async function upload(page, name, bytes) {
  const region = page.getByRole("region", { name: "Вложения" });
  await expect(region).toBeVisible();
  await region.getByLabel("Файл для задачи").setInputFiles({ name, mimeType: "text/plain", buffer: bytes });
  await expect
    .poll(async () => (await files(page)).some((f) => f.filename === name), { timeout: 20000 })
    .toBe(true);
  return (await files(page)).find((f) => f.filename === name).id;
}
try {
  if (state.cleaned) throw new Error("QA fixture already cleaned; do not duplicate the project");
  const alice = await login("alice");
  if (!state.projectId) {
    state.projectIntent ??= command({ name: "Проверка файлов — инфраструктура MVP" });
    await save();
    const r = await api(alice, "/api/v1/projects", "POST", state.projectIntent);
    expect(r.status).toBe(201);
    state.projectId = r.data.id;
    await save();
  }
  if (!state.taskId) {
    state.taskIntent ??= command({
      projectId: state.projectId,
      title: "Материалы команды: проверка загрузки",
    });
    await save();
    const r = await api(alice, "/api/v1/tasks", "POST", state.taskIntent);
    expect(r.status).toBe(201);
    state.taskId = r.data.id;
    state.taskKey = r.data.key;
    await save();
  }
  await alice.goto(origin + "/?task=" + state.taskKey);
  await alice.getByRole("region", { name: "Вложения" }).waitFor();
  if (phase === "normal") {
    // A previous interrupted browser run cannot recover its in-memory multipart draft.
    // Cancel only this fixture's unfinished upload through the canonical, versioned API.
    if (state.cleanId && !state.normalPassed && !state.multipartProof) {
      const old = await current(alice, state.cleanId);
      if (!["preparing", "pending", "completing", "aborting", "aborted"].includes(old.state))
        throw new Error("Existing fixture needs review; refusing to replace a completed upload");
      state.recoveryIntent ??= { commandId: randomUUID(), expectedVersion: old.version };
      await save();
      expect(
        (await api(alice, `/api/v1/uploads/${state.cleanId}/abort`, "POST", state.recoveryIntent)).status,
      ).toBe(201);
      state.failedUploadIds = [...new Set([...(state.failedUploadIds ?? []), state.cleanId])];
      delete state.cleanId;
      delete state.privatePath;
      delete state.recoveryIntent;
      await save();
    }
    const bytes = Buffer.alloc(6 * 1024 * 1024, "A"),
      puts = [];
    alice.on("response", (r) => {
      const u = new URL(r.url());
      if (r.request().method() === "PUT" && u.pathname.startsWith("/polka-files/")) {
        puts.push({ origin: u.origin, status: r.status() });
        state.privatePath ??= u.pathname;
      }
    });
    state.cleanId ??= await upload(alice, "team-materials.txt", bytes);
    await save();
    await expect
      .poll(async () => (await current(alice, state.cleanId)).state, { timeout: 90000 })
      .toBe("available");
    const download = alice.waitForEvent("download");
    await alice.getByRole("button", { name: "Скачать team-materials.txt" }).click();
    const file = await download,
      stream = await file.createReadStream(),
      chunks = [];
    if (!stream) throw new Error("Missing download stream");
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    expect(createHash("sha256").update(Buffer.concat(chunks)).digest("hex")).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    expect(file.suggestedFilename()).toBe("team-materials.txt");
    if (!state.multipartProof) {
      expect(puts.length).toBe(2);
      expect(puts.every((p) => p.origin === origin && p.status === 200)).toBe(true);
      state.multipartProof = {
        parts: puts.length,
        statuses: puts.map((p) => p.status),
        httpsSameOrigin: true,
      };
      await save();
    }
    const eicar = Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
    state.eicarId ??= await upload(alice, "eicar-test.txt", eicar);
    await save();
    await expect
      .poll(async () => (await current(alice, state.eicarId)).state, { timeout: 90000 })
      .toBe("quarantined");
    expect((await api(alice, `/api/v1/uploads/${state.eicarId}/content`)).status).toBe(409);
    const eve = await login("eve");
    expect((await api(eve, `/api/v1/uploads/${state.cleanId}/content`)).status).toBe(404);
    expect((await alice.request.get(origin + state.privatePath)).status()).toBe(403);
    await alice.screenshot({ path: out + "/LAN-files-desktop.png", fullPage: true });
    await alice.setViewportSize({ width: 390, height: 844 });
    expect(await alice.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await alice.screenshot({ path: out + "/LAN-files-mobile.png", fullPage: true });
    state.normalPassed = true;
    await save();
    console.log(
      JSON.stringify({
        phase,
        multipartParts: 2,
        cleanBytes: bytes.length,
        sha256Match: true,
        eicar: "quarantined",
        unauthorizedDownload: 404,
        anonymousObject: 403,
        mobileOverflow: false,
      }),
    );
  } else if (phase === "outage") {
    state.outageId ??= await upload(
      alice,
      "scanner-outage.txt",
      Buffer.from("Synthetic scanner outage probe\n"),
    );
    await save();
    await new Promise((r) => setTimeout(r, 5000));
    const f = await current(alice, state.outageId);
    expect(["pending_scan", "scanning"]).toContain(f.state);
    expect((await api(alice, `/api/v1/uploads/${state.outageId}/content`)).status).toBe(409);
    state.outagePassed = true;
    await save();
    console.log(JSON.stringify({ phase, state: f.state, download: 409 }));
  } else {
    await expect
      .poll(async () => (await current(alice, state.outageId)).state, { timeout: 120000 })
      .toBe("available");
    for (const id of [state.cleanId, state.eicarId, state.outageId]) {
      const f = await current(alice, id);
      if (!["deleting", "deleted"].includes(f.state))
        expect(
          (
            await api(alice, `/api/v1/uploads/${id}/delete`, "POST", {
              commandId: randomUUID(),
              expectedVersion: f.version,
            })
          ).status,
        ).toBe(201);
    }
    const r = await api(alice, "/api/v1/projects");
    const project = r.data.find((p) => p.id === state.projectId);
    expect(
      (
        await api(
          alice,
          "/api/v1/projects/" + state.projectId,
          "PATCH",
          command({ archived: true }, project.version),
        )
      ).status,
    ).toBe(200);
    state.cleaned = true;
    await save();
    console.log(JSON.stringify({ phase, resumedScan: "available", syntheticProjectArchived: true }));
  }
} catch (error) {
  // Capture the synthetic UI only; never persist sessions, headers or signed query strings.
  const page = contexts[0]?.pages()[0];
  if (page) await page.screenshot({ path: out + "/LAN-files-failure.png", fullPage: true }).catch(() => {});
  throw error;
} finally {
  for (const c of contexts) await c.close();
  await browser.close();
}
