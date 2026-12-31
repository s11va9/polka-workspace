import { FieldDefinitionSchema, z } from "@polka/contracts";
import { readFile, writeFile } from "node:fs/promises";
import { TaskCardSchema, ProjectSchema, TaskClocksSchema, type TaskClock } from "@polka/contracts";
import { pool } from "@polka/db";
import { token, request, command, apiURL } from "../helpers.js";
if (process.env.APP_ENV !== "test" || apiURL !== "http://api:3000")
  throw new Error("Disposable test contour required");
const path = ".local/evidence/clock-restart-state.json";
type State = {
  projectCommand: string;
  taskCommand: string;
  watchCommand: string;
  countdownCommand: string;
  projectId?: string;
  taskId?: string;
  before?: TaskClock[];
};
const save = (x: State) => writeFile(path, JSON.stringify(x, null, 2) + "\n", { mode: 0o600 });
async function state(): Promise<State> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as State;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const x = {
    projectCommand: crypto.randomUUID(),
    taskCommand: crypto.randomUUID(),
    watchCommand: crypto.randomUUID(),
    countdownCommand: crypto.randomUUID(),
  };
  await save(x);
  return x;
}
async function run() {
  const x = await state(),
    jwt = await token();
  const read = async () => {
    const r = await request(`/api/v1/tasks/${x.taskId}/clocks`, jwt);
    if (!r.ok) throw new Error("Clock query failed " + r.status);
    return TaskClocksSchema.parse(await r.json()).clocks;
  };
  if (process.argv[2] === "prepare") {
    if (!x.projectId) {
      const r = await request("/api/v1/projects", jwt, "POST", {
        commandId: x.projectCommand,
        payload: { name: "F096 — проверка перезапуска" },
      });
      if (!r.ok) throw new Error("Project create failed " + r.status);
      x.projectId = ProjectSchema.parse(await r.json()).id;
      await save(x);
    }
    if (!x.taskId) {
      const r = await request("/api/v1/tasks", jwt, "POST", {
        commandId: x.taskCommand,
        payload: { projectId: x.projectId, title: "Сохранность общего отсчёта" },
      });
      if (!r.ok) throw new Error("Task create failed " + r.status);
      x.taskId = TaskCardSchema.parse(await r.json()).id;
      await save(x);
    }
    for (const kind of ["stopwatch", "countdown"] as const) {
      const r = await request(`/api/v1/tasks/${x.taskId}/clocks/commands`, jwt, "POST", {
        commandId: kind === "stopwatch" ? x.watchCommand : x.countdownCommand,
        expectedVersion: 0,
        payload: { kind, action: "start", ...(kind === "countdown" ? { durationSeconds: 3600 } : {}) },
      });
      if (!r.ok) throw new Error("Start failed " + r.status);
    }
    x.before = await read();
    await save(x);
    console.log(
      JSON.stringify({ prepared: true, projectId: x.projectId, taskId: x.taskId, clocks: x.before }),
    );
  } else if (process.argv[2] === "verify") {
    if (!x.taskId || !x.before) throw new Error("Missing prepared fixture");
    const after = await read();
    for (const before of x.before) {
      const a = after.find((c) => c.kind === before.kind);
      if (
        !a ||
        a.state !== "running" ||
        a.version !== before.version ||
        a.elapsedMs <= before.elapsedMs ||
        Date.parse(a.serverNow) <= Date.parse(before.serverNow)
      )
        throw new Error("Clock did not survive restart");
    }
    const card = TaskCardSchema.parse(await (await request(`/api/v1/tasks/${x.taskId}`, jwt)).json());
    const r = await request(
      `/api/v1/tasks/${x.taskId}`,
      jwt,
      "PATCH",
      command({ status: "done" }, card.version),
    );
    if (!r.ok) throw new Error("Close failed " + r.status);
    const closed = TaskCardSchema.parse(await r.json());
    if (!closed.clocks?.every((c) => c.state === "paused")) throw new Error("Close did not stop clocks");
    console.log(
      JSON.stringify({
        restartVerified: true,
        sameVersions: true,
        elapsedAdvanced: true,
        after,
        canonicalCloseStoppedBoth: true,
      }),
    );
  } else if (process.argv[2] === "defaults") {
    if (!x.projectId) throw new Error("Missing authorized project fixture");
    const r = await request(`/api/v1/projects/${x.projectId}/fields`, jwt);
    if (!r.ok) throw new Error("Default fields query failed " + r.status);
    const fields = z.array(FieldDefinitionSchema).parse(await r.json());
    const wanted = { Сложность: "select", Спринт: "sprint" };
    for (const [name, type] of Object.entries(wanted))
      if (!fields.some((f) => f.name === name && f.type === type && !f.archived))
        throw new Error("Missing default mechanism: " + name);
    console.log(
      JSON.stringify({
        defaultStockVerified: true,
        fields: fields.map((f) => ({ name: f.name, type: f.type, showOnCard: f.showOnCard })),
      }),
    );
  } else throw new Error("prepare, verify or defaults required");
}
try {
  await run();
} finally {
  await pool.end();
}
