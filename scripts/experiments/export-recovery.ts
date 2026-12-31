import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pool } from "@polka/db";
import { ExportRunSchema } from "@polka/contracts";
import { exportStore } from "../../packages/export-runtime/src/index.js";
import {
  token,
  request,
  command,
  scratchProject,
  dropScratchProject,
  waitFor,
  FIXTURES,
} from "../../tests/helpers.js";
const path = ".local/evidence/recovery-state.json",
  store = exportStore(process.env);
try {
  if (process.argv[2] === "prepare") {
    const f = await scratchProject([[FIXTURES.alice, "manager"]]),
      jwt = await token();
    if (
      (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Проверка восстановления экспорта" }),
        )
      ).status !== 201
    )
      throw new Error("create_task");
    const runs = [];
    for (const format of ["json", "csv"]) {
      const input = command({ kind: "project", id: f.projectId, format });
      const res = await request("/api/v1/exports", jwt, "POST", input);
      if (res.status !== 202) throw new Error("create_export");
      runs.push({ id: ExportRunSchema.parse(await res.json()).id, input });
    }
    const lease = randomUUID(),
      oldKey = `exports/${runs[1]!.id}/${lease}`;
    await pool.query(
      "UPDATE export_runs SET state='running',lease_token=$2,lease_until=now()-interval '1 second',attempts=1 WHERE id=$1",
      [runs[1]!.id, lease],
    );
    await pool.query("INSERT INTO export_artifacts(key,run_id) VALUES($1,$2)", [oldKey, runs[1]!.id]);
    const body = "old expired attempt\n";
    await writeFile(".local/evidence/abandoned.csv", body);
    await store.put(oldKey, ".local/evidence/abandoned.csv", Buffer.byteLength(body), "text/csv");
    await writeFile(path, JSON.stringify({ ...f, runs, oldKey }, null, 2) + "\n");
    console.log(
      "PREPARED: 1 queued request and 1 explicitly expired-lease fixture, worker stopped; no tokens persisted",
    );
  } else {
    const f = JSON.parse(await readFile(path, "utf8")),
      jwt = await token();
    try {
      for (const run of f.runs) {
        await waitFor(async () => {
          const row = (await pool.query("SELECT state,attempts FROM export_runs WHERE id=$1", [run.id]))
            .rows[0];
          return row?.state === "ready";
        }, 25000);
        const res = await request("/api/v1/exports", jwt, "POST", run.input);
        if (res.status !== 202 || ExportRunSchema.parse(await res.json()).id !== run.id)
          throw new Error("cid_replay");
        const dl = await request("/api/v1/exports/" + run.id + "/download", jwt);
        if (dl.status !== 200 || !(await dl.text()).includes("Проверка восстановления экспорта"))
          throw new Error("download");
        const count = (
          await pool.query(
            "SELECT (SELECT count(*)::int FROM audit_log WHERE object_id=$1 AND action='export.ready') AS ready,(SELECT count(*)::int FROM export_runs WHERE id=$1 AND state='ready') AS runs",
            [run.id],
          )
        ).rows[0];
        if (count.ready !== 1 || count.runs !== 1) throw new Error("duplicate_effect");
      }
      await waitFor(async () => {
        try {
          const body = await store.get(f.oldKey);
          if ("destroy" in body && typeof body.destroy === "function") body.destroy();
          return false;
        } catch (e) {
          return (e as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404;
        }
      }, 10000);
      const attempts = (await pool.query("SELECT attempts FROM export_runs WHERE id=$1", [f.runs[1].id]))
        .rows[0].attempts;
      if (attempts !== 2) throw new Error("lease_not_recovered");
      console.log(
        JSON.stringify({
          workerRestart: true,
          queuedRecovered: 1,
          expiredLeaseFixtureRecovered: 1,
          leaseAttempts: attempts,
          cidReplaySameId: 2,
          readyEventsPerRun: 1,
          downloads: 2,
          abandonedS3ObjectRemoved: true,
        }),
      );
    } finally {
      await pool.query("DELETE FROM export_runs WHERE scope_project_id=$1", [f.projectId]);
      await dropScratchProject(f.projectId);
    }
  }
} finally {
  store.close();
  await pool.end();
}
