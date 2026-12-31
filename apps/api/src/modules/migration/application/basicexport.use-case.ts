import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import {
  ExportRunSchema,
  exportFilename,
  ExportListSchema,
  type ExportCreate,
  type ExportCancel,
  type ExportTarget,
} from "@polka/contracts";
import { journal } from "@polka/identity-port";
import {
  exportCard,
  findExport,
  exportScope,
  insertExport,
  exportStore,
  exportContentType,
  type ExportRow,
} from "@polka/export-runtime";
import { idempotent, assertVersion, emit } from "../../../commands.js";
const store = exportStore(process.env);
export function createExport(actor: Actor, input: ExportCreate) {
  return transaction(async (c) => {
    await exportScope(c, actor, input.payload);
    return idempotent(c, actor, "export.create", input.commandId, input, ExportRunSchema, async () => {
      const card = await insertExport(c, actor, input.payload, input.language);
      await emit(
        c,
        actor,
        {
          eventType: "export.requested",
          aggregateId: card.id,
          aggregateVersion: card.version,
          scopeId: actor.id,
          payload: { exportId: card.id },
        },
        input.commandId,
      );
      return card;
    });
  });
}
export function getExport(actor: Actor, id: string) {
  return transaction(async (c) => {
    const row = await findExport(c, actor, id);
    await exportScope(c, actor, row.target, row);
    return exportCard(row);
  });
}
export function listExports(actor: Actor, target: ExportTarget) {
  return transaction(async (c) => {
    const scope = await exportScope(c, actor, target);
    const rows = (
      await c.query<ExportRow>(
        "SELECT * FROM export_runs WHERE actor_id=$1 AND organization_id=$2 AND target=$3 ORDER BY created_at DESC,id DESC LIMIT 20",
        [actor.id, actor.organizationId, JSON.stringify(target)],
      )
    ).rows;
    return ExportListSchema.parse(
      rows
        .filter(
          (r) =>
            r.scope_project_id === scope.scope_project_id &&
            r.scope_owner_id === scope.scope_owner_id &&
            r.source_page_id === scope.source_page_id,
        )
        .map(exportCard),
    );
  });
}
export function cancelExport(actor: Actor, id: string, input: ExportCancel) {
  return transaction(async (c) => {
    const discovered = await findExport(c, actor, id);
    await exportScope(c, actor, discovered.target, discovered);
    return idempotent(
      c,
      actor,
      "export.cancel",
      input.commandId,
      { id, ...input },
      ExportRunSchema,
      async () => {
        const row = await findExport(c, actor, id, true);
        assertVersion(row.version, input.expectedVersion);
        if (!["queued", "running", "ready"].includes(row.state))
          throw new DomainError("conflict", 409, "Выгрузка уже завершена");
        const cancelled = (
          await c.query<ExportRow>(
            "UPDATE export_runs SET state='cancelled',version=version+1 WHERE id=$1 RETURNING *",
            [discovered.id],
          )
        ).rows[0]!;
        await journal(c, {
          organizationId: actor.organizationId,
          actor,
          action: "export.cancelled",
          objectType: "export",
          objectId: id,
        });
        await emit(
          c,
          actor,
          {
            eventType: "export.cancelled",
            aggregateId: id,
            aggregateVersion: cancelled.version,
            scopeId: actor.id,
            payload: { exportId: id },
          },
          input.commandId,
        );
        return exportCard(cancelled);
      },
    );
  });
}
export async function downloadExport(actor: Actor, id: string) {
  const initial = await transaction(async (c) => {
    const r = await findExport(c, actor, id);
    await exportScope(c, actor, r.target, r);
    if (r.state !== "ready" || !r.artifact_key || r.expires_at.getTime() <= Date.now())
      throw new DomainError("export_unavailable", 409, "Выгрузка ещё не готова или истекла");
    return r;
  });
  const body = await store.get(initial.artifact_key!);
  try {
    await transaction(async (c) => {
      const row = await findExport(c, actor, id);
      await exportScope(c, actor, row.target, row);
      if (
        row.state !== "ready" ||
        row.artifact_key !== initial.artifact_key ||
        row.expires_at.getTime() <= Date.now()
      )
        throw new DomainError("export_unavailable", 409, "Выгрузка недоступна");
      await journal(c, {
        organizationId: actor.organizationId,
        actor,
        action: "export.downloaded",
        objectType: "export",
        objectId: id,
      });
    });
  } catch (e) {
    if ("destroy" in body && typeof body.destroy === "function") body.destroy();
    throw e;
  }
  return {
    body,
    size: Number(initial.bytes),
    type: exportContentType(initial.target.format),
    language: initial.language,
    localizedFilename: exportFilename(exportCard(initial)),
    filename: `polka-${initial.target.kind}-${id}.${initial.target.format === "markdown" ? "md" : initial.target.format}`,
  };
}
