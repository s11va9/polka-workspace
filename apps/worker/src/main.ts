import { exportStore, processExport, cleanupExports, cleanupExportSpools } from "@polka/export-runtime";
import { PgBoss } from "pg-boss";
import { writeFile } from "node:fs/promises";
import { dispatchBatch } from "./outbox.js";
import { pool, transaction } from "@polka/db";
import { EventSchema } from "@polka/contracts";
import { deliverInvitation, expireInvitations } from "@polka/identity-port";
import { retainJournal } from "./retention.js";
import { fileWorker } from "./files.js";
import { compactDocuments } from "./documents.js";
import { consumeNotificationEvent, deliverNotification, sweepReminders } from "@polka/notification-delivery";
import { mailSender, notificationMailSender } from "./mail.js";
const boss = new PgBoss({
  connectionString: process.env.DATABASE_URL ?? "",
  schema: "pgboss",
  createSchema: process.env.POLKA_PGBOSS_PREPARED !== "1",
});
boss.on("error", () => console.error("queue_error"));
await boss.start();
await boss.createQueue("prototype-event-effect", { retryLimit: 5, retryDelay: 1, retryBackoff: true });
await boss.work<{ eventId: string }>(
  "prototype-event-effect",
  // A fetch waits for the polling interval, so one job per fetch caps the consumer at one event per
  // second and a backlog grows with every new event type. Take a dispatcher-sized batch and keep
  // fetching while batches come back full.
  { pollingIntervalSeconds: 1, batchSize: 20, burstWhenBatchFull: true },
  async (jobs) => {
    for (const job of jobs)
      await transaction(async (c) => {
        await c.query("INSERT INTO event_effects(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [
          "prototype",
          job.data.eventId,
        ]);
      });
  },
);
// Durable export ledger is authoritative. Minute recovery handles missed hints and expired leases.
const exportsStore = exportStore(process.env);
await boss.createQueue("project-exports", { policy: "exclusive", retryLimit: 3, retryDelay: 15 });
await boss.schedule("project-exports", "* * * * *", null, { tz: "UTC" });
await boss.work("project-exports", { pollingIntervalSeconds: 1 }, async () => {
  for (let i = 0; i < 5; i++) if (!(await processExport(exportsStore))) break;
  await cleanupExports(exportsStore);
  await cleanupExportSpools();
});
await boss.send("project-exports", null, { singletonKey: "sweep" });
const exportNotices = await pool.connect();
exportNotices.on("notification", () => {
  void boss
    .send("project-exports", null, { singletonKey: "sweep" })
    .catch(() => console.error("export_enqueue_failed"));
});
exportNotices.on("error", () => console.error("export_notice_failed"));
await exportNotices.query("LISTEN polka_exports");
// Journal retention once a day at 03:17 UTC; pg-boss sends each scheduled run to one worker only.
await boss.createQueue("audit-retention", { retryLimit: 3, retryDelay: 60 });
await boss.schedule("audit-retention", "17 3 * * *", null, { tz: "UTC" });
await boss.work("audit-retention", async () => {
  await retainJournal();
});
// F-093 invitation mail: one job per invitation. The exclusive policy keeps at most one job per
// invitation waiting or running (a repeated outbox dispatch adds none); the delivery row decides
// whether mail goes out (identity-port invitations.ts). A failed attempt is retried with backoff and
// the final failure is journalled; a delivery claimed by another worker is retried after it.
const send = mailSender(process.env);
const origin = process.env.WEB_ORIGIN ?? "http://localhost:4173";
await boss.createQueue("invitation-mail", {
  policy: "exclusive",
  retryLimit: 6,
  retryDelay: 30,
  retryBackoff: true,
});
await boss.work<{ invitationId: string }>("invitation-mail", { pollingIntervalSeconds: 1 }, async (jobs) => {
  for (const job of jobs)
    if ((await deliverInvitation(job.data.invitationId, send, origin)) === "busy")
      throw new Error("invitation_mail_claimed");
});
// Expired invitations are closed every 15 minutes by the system actor; accept checks expiry itself.
await boss.createQueue("invitation-expiry", { retryLimit: 3, retryDelay: 60 });
await boss.schedule("invitation-expiry", "*/15 * * * *", null, { tz: "UTC" });
await boss.work("invitation-expiry", async () => {
  await expireInvitations();
});
// Durable file manifest is authoritative; these singleton jobs recover missed outbox delivery/restarts.
const files = fileWorker(process.env);
await boss.createQueue("file-lifecycle", { policy: "exclusive", retryLimit: 3, retryDelay: 15 });
await boss.work("file-lifecycle", { pollingIntervalSeconds: 1 }, async () => {
  await files.process();
});
await boss.schedule("file-lifecycle", "* * * * *", null, { tz: "UTC" });
await boss.send("file-lifecycle", null, { singletonKey: "sweep" });
// Commit-time hint wakes page uploads too; the minute sweep remains the durable recovery path.
const fileNotices = await pool.connect();
fileNotices.on("notification", (notice) => {
  if (notice.channel === "polka_file_jobs")
    void boss
      .send("file-lifecycle", null, { singletonKey: "sweep" })
      .catch(() => console.error("file_notice_enqueue_failed"));
});
fileNotices.on("error", () => console.error("file_notice_failed"));
await fileNotices.query("LISTEN polka_file_jobs");

await boss.createQueue("file-orphans", { policy: "exclusive", retryLimit: 3, retryDelay: 60 });
await boss.schedule("file-orphans", "* * * * *", null, { tz: "UTC" });
await boss.work("file-orphans", async () => {
  await files.cleanup();
});
// Enable only after every API/collab/worker instance uses the checkpoint-aware image.
// Pruning is incompatible with rollback to old log-only readers.
if (process.env.DOCUMENT_COMPACTION_ENABLED === "1") {
  await boss.createQueue("document-compaction", { policy: "exclusive", retryLimit: 3, retryDelay: 60 });
  await boss.schedule("document-compaction", "*/5 * * * *", null, { tz: "UTC" });
  await boss.work("document-compaction", async () => {
    await compactDocuments();
  });
}
// Work templates and recurring tasks are excluded from the current MVP.
// Retain persisted schedules/outcomes, but register no consumer or startup sweep.
// Remove the old scheduler entry so it does not accumulate unconsumed jobs.
await boss.unschedule("work-recurrences");
const notificationSend = notificationMailSender(process.env);
await boss.createQueue("notifications-event", { retryLimit: 5, retryDelay: 1, retryBackoff: true });
await boss.work<{ event: unknown }>(
  "notifications-event",
  { pollingIntervalSeconds: 1, batchSize: 20, burstWhenBatchFull: true },
  async (jobs) => {
    for (const job of jobs) await consumeNotificationEvent(EventSchema.parse(job.data.event));
    await boss.send("notifications-delivery", null, { singletonKey: "sweep" });
  },
);
await boss.createQueue("notifications-delivery", { policy: "exclusive", retryLimit: 3, retryDelay: 30 });
await boss.schedule("notifications-delivery", "* * * * *", null, { tz: "UTC" });
await boss.work("notifications-delivery", async () => {
  for (let i = 0; i < 10; i++) {
    const result = await deliverNotification(notificationSend, origin);
    if (result === "idle" || result === "disabled") break;
  }
});
await boss.createQueue("notifications-reminders", { policy: "exclusive", retryLimit: 3, retryDelay: 60 });
await boss.schedule("notifications-reminders", "*/5 * * * *", null, { tz: "UTC" });
await boss.work("notifications-reminders", async () => {
  await sweepReminders();
});
let running = false;
let stopped = false;
let nextHeartbeat = 0;
async function dispatch() {
  if (running || stopped) return;
  running = true;
  try {
    await transaction((client) => dispatchBatch(client, boss));
    if (Date.now() >= nextHeartbeat) {
      await pool.query(
        `INSERT INTO job_runs(job,last_success_at,last_result)
         SELECT 'outbox',now(),jsonb_build_object(
           'quarantined',count(*) FILTER(WHERE quarantined_at IS NOT NULL),
           'pending',count(*) FILTER(WHERE quarantined_at IS NULL),
           'oldestSeconds',coalesce(extract(epoch FROM now()-min(created_at) FILTER(WHERE quarantined_at IS NULL)),0))
         FROM outbox_events WHERE dispatched_at IS NULL
         ON CONFLICT(job) DO UPDATE SET last_success_at=now(),last_result=EXCLUDED.last_result`,
      );
      await writeFile("/tmp/polka-ready", "");
      nextHeartbeat = Date.now() + 10000;
    }
  } catch {
    console.error("outbox_dispatch_failed");
  } finally {
    running = false;
  }
}
const timer = setInterval(() => void dispatch(), 300);
void dispatch();
console.log("Polka worker ready");
async function shutdown() {
  stopped = true;
  clearInterval(timer);
  while (running) await new Promise((r) => setTimeout(r, 25));
  await boss.stop();
  exportNotices.release();
  exportsStore.close();
  fileNotices.release();
  files.close();
  await pool.end();
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
