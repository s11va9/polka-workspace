import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { TaskClocksSchema, type TaskClockCommand } from "@polka/contracts";
import { lockSession } from "@polka/identity-port";
import { idempotent, assertVersion } from "../../../commands.js";
import { taskAccess } from "./access.use-case.js";
import { card, record } from "./tasks.use-case.js";
import * as tasks from "../infrastructure/task.repository.js";
import * as clocks from "../infrastructure/systemstickers.repository.js";
import { clockView } from "../domain/systemstickers.js";
export async function readTaskClocks(actor: Actor, id: string) {
  return transaction(async (c) => {
    await taskAccess(c, actor, id, "read");
    const result = TaskClocksSchema.parse({ clocks: (await clocks.clockViews(c, [id])).get(id) ?? [] });
    await lockSession(c, actor);
    return result;
  });
}
export async function commandTaskClock(actor: Actor, id: string, input: TaskClockCommand) {
  return transaction(async (c) => {
    await taskAccess(c, actor, id, "edit_fields");
    const task = (await tasks.findById(c, actor.organizationId, id))!;
    const result = await idempotent(
      c,
      actor,
      "task.clock",
      input.commandId,
      { id, ...input },
      TaskClocksSchema,
      async () => {
        const p = input.payload,
          existing = await clocks.find(c, id, p.kind),
          at = await clocks.now(c);
        assertVersion(existing?.version ?? 0, input.expectedVersion);
        if (p.action === "start" && task.status === "done")
          throw new DomainError("conflict", 409, "Сначала откройте завершённую задачу");
        if (!existing && p.action !== "start")
          throw new DomainError("conflict", 409, "Сначала запустите таймер");
        const duration = p.kind === "countdown" ? (p.durationSeconds ?? existing?.duration_seconds) : null;
        if (p.kind === "countdown" && !duration)
          throw new DomainError("invalid_clock", 400, "Укажите длительность таймера");
        const before = await card(c, actor, task);
        let elapsed = existing ? clockView(existing, at).elapsedMs : 0;
        if (
          p.action === "reset" ||
          existing?.state === "disabled" ||
          (p.durationSeconds !== undefined && p.durationSeconds !== existing?.duration_seconds)
        )
          elapsed = 0;
        if (p.action === "start" && existing?.state === "running")
          throw new DomainError("conflict", 409, "Таймер уже запущен");
        if (p.action === "pause" && existing?.state !== "running")
          throw new DomainError("conflict", 409, "Таймер уже остановлен");
        if (p.action === "start" && duration !== null && elapsed >= duration! * 1000)
          throw new DomainError("conflict", 409, "Сбросьте завершённый таймер перед запуском");
        const state = p.action === "start" ? "running" : p.action === "remove" ? "disabled" : "paused";
        if (state === "disabled") elapsed = 0;
        await c.query(
          `INSERT INTO task_clocks(task_id,kind,state,elapsed_ms,started_at,duration_seconds)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(task_id,kind) DO UPDATE SET state=$3,elapsed_ms=$4,
    started_at=$5,duration_seconds=$6,version=task_clocks.version+1`,
          [id, p.kind, state, elapsed, state === "running" ? at : null, duration],
        );
        // Normal task version/history/outbox invalidates every existing view. The
        // clock itself retains an independent CAS version (including tombstones).
        const after = await card(c, actor, await tasks.update(c, task, {}));
        await record(c, actor, input.commandId, "task.updated", before, after);
        return TaskClocksSchema.parse({ clocks: after.clocks ?? [] });
      },
    );
    await lockSession(c, actor);
    return result;
  });
}
