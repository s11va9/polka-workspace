import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { pool } from "@polka/db";
import { claimRecurrence } from "@polka/automation-runtime";
import { TaskCardSchema, WorkTemplateCardSchema, RecurrenceSchema } from "@polka/contracts";
import {
  token,
  request,
  scratchProject,
  dropScratchProject,
  command,
  FIXTURES,
  waitFor,
} from "../helpers.js";
const file = process.env.RECURRENCE_RECOVERY_ARTIFACT;
assert(file, "Set private disposable artifact path");
type Saved = { projectId: string; scheduleId: string; occurrenceId: string; completedJobs?: number };
try {
  const stage = process.argv[2];
  if (stage === "prepare") {
    const f = await scratchProject([[FIXTURES.alice, "manager"]]),
      jwt = await token();
    const start = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10),
      end = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const task = TaskCardSchema.parse(
      await (
        await request(
          "/api/v1/tasks",
          jwt,
          "POST",
          command({ projectId: f.projectId, title: "Проверка восстановления worker", dueDate: start }),
        )
      ).json(),
    );
    const t = WorkTemplateCardSchema.parse(
      await (
        await request(`/api/v1/projects/${f.projectId}/work-templates`, jwt, "POST", {
          commandId: crypto.randomUUID(),
          expectedSourceVersion: task.version,
          payload: { sourceTaskId: task.id, name: "Восстановление" },
        })
      ).json(),
    );
    const s = RecurrenceSchema.parse(
      await (
        await request(
          `/api/v1/projects/${f.projectId}/recurrences`,
          jwt,
          "POST",
          command({
            name: "Три долговечных запуска",
            templateId: t.id,
            payload: {
              revisionId: t.revisionId,
              projectId: f.projectId,
              boardId: task.boardId,
              dateOffsetDays: 0,
            },
            pattern: {
              startDate: start,
              endDate: end,
              count: 3,
              frequency: "DAILY",
              time: "00:00",
              timeZone: "UTC",
            },
          }),
        )
      ).json(),
    );
    const others = (
        await pool.query<{ id: string }>("SELECT id FROM recurrence_schedules WHERE id<>$1", [s.id])
      ).rows.map((x) => x.id),
      claim = await claimRecurrence(others);
    assert(claim);
    assert.equal(claim.scheduleId, s.id);
    // Represents a dead worker's persisted lease. No execution occurred; token is discarded, never stored.
    await pool.query(
      "UPDATE recurrence_occurrences SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",
      [claim.occurrenceId],
    );
    await writeFile(
      file,
      JSON.stringify({ projectId: f.projectId, scheduleId: s.id, occurrenceId: claim.occurrenceId }),
    );
    console.log("PREPARED: durable expired claim, zero cloned tasks");
  } else {
    const saved = JSON.parse(await readFile(file, "utf8")) as Saved;
    if (stage === "cleanup") {
      await dropScratchProject(saved.projectId);
      console.log("CLEANED own fixture");
    } else {
      await waitFor(
        async () =>
          Number(
            (
              await pool.query(
                "SELECT count(*)::int AS n FROM recurrence_occurrences WHERE schedule_id=$1 AND state='completed'",
                [saved.scheduleId],
              )
            ).rows[0].n,
          ) === 3,
        20000,
      );
      assert.equal(
        (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [saved.projectId]))
          .rows[0].n,
        4,
      );
      assert.equal(
        (await pool.query("SELECT state FROM recurrence_schedules WHERE id=$1", [saved.scheduleId])).rows[0]
          .state,
        "completed",
      );
      assert.equal(
        (await pool.query("SELECT generation FROM recurrence_occurrences WHERE id=$1", [saved.occurrenceId]))
          .rows[0].generation,
        2,
      );
      if (stage === "after-first") {
        await waitFor(
          async () =>
            Number(
              (
                await pool.query(
                  "SELECT count(*)::int AS n FROM pgboss.job WHERE name='work-recurrences' AND state='completed'",
                )
              ).rows[0].n,
            ) > 0,
        );
        saved.completedJobs = (
          await pool.query(
            "SELECT count(*)::int AS n FROM pgboss.job WHERE name='work-recurrences' AND state='completed'",
          )
        ).rows[0].n;
        await writeFile(file, JSON.stringify(saved));
        console.log(
          "PASS first real worker start: reclaimed dead lease, exactly3 completed occurrences/3 new tasks",
        );
      } else if (stage === "after-second") {
        await waitFor(
          async () =>
            Number(
              (
                await pool.query(
                  "SELECT count(*)::int AS n FROM pgboss.job WHERE name='work-recurrences' AND state='completed'",
                )
              ).rows[0].n,
            ) > (saved.completedJobs ?? 0),
          20000,
        );
        assert.equal(
          (await pool.query("SELECT count(*)::int AS n FROM tasks WHERE project_id=$1", [saved.projectId]))
            .rows[0].n,
          4,
        );
        console.log("PASS second real worker restart: completed queue sweep, no duplicate tasks/outcomes");
      } else throw new Error("Unknown stage");
    }
  }
} finally {
  await pool.end();
}
