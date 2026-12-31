// Disposable profiling entrypoint only: no HTTP/debug route, SQL parameters or document contents.
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pool } from "@polka/db";
let phase = "warmup",
  started = performance.now(),
  cpu = process.cpuUsage();
let sql = 0,
  readerBatches = 0,
  peakRss = 0,
  peakWaiting = 0;
pool.on("connect", (client) => {
  const query = client.query;
  client.query = function (...args: unknown[]) {
    const text = typeof args[0] === "string" ? args[0] : "";
    sql++;
    if (text.startsWith("SELECT id,organization_id,account_type,enabled FROM users")) readerBatches++;
    return Reflect.apply(query, client, args);
  } as typeof client.query;
});
const metric = setInterval(() => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
  peakWaiting = Math.max(peakWaiting, pool.waitingCount);
}, 20);
const limit = (path: string) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "unavailable";
  }
};
const listener = await pool.connect();
listener.on("notification", (notice) => {
  if (
    notice.channel !== "polka_collab_profile" ||
    !["fifty", "hundred-warmup", "hundred", "finished"].includes(notice.payload ?? "")
  )
    return;
  const usage = process.cpuUsage(cpu);
  console.log(
    JSON.stringify({
      experiment: "F025-collab-process",
      phase,
      elapsedMs: Number((performance.now() - started).toFixed(2)),
      sql,
      readerBatches,
      peakRssMiB: Number((peakRss / 1048576).toFixed(2)),
      peakPoolWaiting: peakWaiting,
      cpuUserMs: usage.user / 1000,
      cpuSystemMs: usage.system / 1000,
      cpuLimit: limit("/sys/fs/cgroup/cpu.max"),
      memoryLimit: limit("/sys/fs/cgroup/memory.max"),
    }),
  );
  phase = notice.payload!;
  started = performance.now();
  cpu = process.cpuUsage();
  sql = readerBatches = peakRss = peakWaiting = 0;
});
await listener.query("LISTEN polka_collab_profile");
process.on("SIGTERM", () => {
  clearInterval(metric);
  listener.release();
});
process.on("SIGINT", () => {
  clearInterval(metric);
  listener.release();
});
await import("../../apps/collab/src/main.js");
