import { randomUUID } from "node:crypto";
import { transaction } from "@polka/db";
import { DomainError, SYSTEM_ACTOR } from "@polka/kernel";
import { Label, z } from "@polka/contracts";
import { journal } from "@polka/identity-port";
// One-time install command: makes the first superuser. The password lives
// only in Keycloak; the command takes an email and a name, writes the journal and refuses to run once
// a superuser exists or is already pending. Creates the organization on a fresh installation.
export const BootstrapInputSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  name: Label(200),
  organization: Label(200).optional(),
});
export type BootstrapResult = { organizationId: string; state: "granted" | "pending_first_sign_in" };
export async function bootstrapSuperuser(raw: unknown): Promise<BootstrapResult> {
  const input = BootstrapInputSchema.parse(raw);
  return transaction(async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(hashtext('polka_bootstrap_superuser'))");
    const organizations = await c.query<{ id: string }>("SELECT id FROM organizations ORDER BY id LIMIT 2");
    if (organizations.rows.length > 1)
      throw new DomainError(
        "conflict",
        409,
        "Несколько организаций: первый суперпользователь назначается вручную",
      );
    let organizationId = organizations.rows[0]?.id;
    if (!organizationId) {
      if (!input.organization) throw new DomainError("validation_error", 400, "Укажите название организации");
      organizationId = randomUUID();
      await c.query("INSERT INTO organizations(id,name) VALUES($1,$2)", [organizationId, input.organization]);
    }
    const existing = await c.query(
      "SELECT 1 FROM users WHERE organization_id=$1 AND global_role='superuser' UNION ALL SELECT 1 FROM bootstrap_grants WHERE organization_id=$1",
      [organizationId],
    );
    if (existing.rowCount)
      throw new DomainError("conflict", 409, "Суперпользователь уже есть: команда больше не нужна");
    const user = await c.query<{ id: string }>(
      "UPDATE users SET global_role='superuser',version=version+1 WHERE organization_id=$1 AND email=$2 AND email_verified AND enabled RETURNING id",
      [organizationId, input.email],
    );
    const id = user.rows[0]?.id;
    if (id) {
      await journal(c, {
        organizationId,
        actor: SYSTEM_ACTOR,
        action: "user.role_granted",
        objectType: "user",
        objectId: id,
        targetUserId: id,
        reason: "Команда установки: первый суперпользователь",
      });
      return { organizationId, state: "granted" };
    }
    // Not signed in yet: the role is granted when this verified email signs in for the first time.
    await c.query(
      "INSERT INTO bootstrap_grants(organization_id,email,global_role,name) VALUES($1,$2,'superuser',$3)",
      [organizationId, input.email, input.name],
    );
    await journal(c, {
      organizationId,
      actor: SYSTEM_ACTOR,
      action: "superuser.bootstrap_pending",
      objectType: "organization",
      objectId: organizationId,
      reason: "Команда установки: первый суперпользователь",
    });
    return { organizationId, state: "pending_first_sign_in" };
  });
}
