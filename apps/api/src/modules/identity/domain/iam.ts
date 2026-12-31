import { DomainError } from "@polka/kernel";
import type { AccountType, GlobalRole } from "@polka/contracts";
// Global roles (docs/evidence/S01/roles-decision.md). Administrators manage accounts but never see
// project content; there is no break-glass access.
export type UserState = { globalRole: GlobalRole; enabled: boolean };
export type UserChange = {
  enabled?: boolean | undefined;
  globalRole?: GlobalRole | undefined;
  accountType?: AccountType | undefined;
};
export const isAdministrator = (role: GlobalRole) => role === "superuser" || role === "admin";
export function requireAdministrator(role: GlobalRole) {
  if (!isAdministrator(role)) throw new DomainError("forbidden", 403, "Доступно только администраторам");
}
// A superuser may change anything. An administrator changes only ordinary users and cannot hand out
// another global role; administrators and superusers are changed only by a superuser.
export function assertUserChange(actorRole: GlobalRole, target: UserState, change: UserChange) {
  requireAdministrator(actorRole);
  if (actorRole === "superuser") return;
  if (target.globalRole !== "user")
    throw new DomainError(
      "forbidden",
      403,
      "Администраторов и суперпользователей меняет только суперпользователь",
    );
  if (change.globalRole !== undefined && change.globalRole !== "user")
    throw new DomainError("forbidden", 403, "Назначать администраторов может только суперпользователь");
}
// The last enabled superuser can be neither disabled nor demoted.
export function assertSuperuserRemains(
  target: UserState,
  change: UserChange,
  otherEnabledSuperusers: number,
) {
  const losing =
    target.globalRole === "superuser" &&
    target.enabled &&
    (change.enabled === false || (change.globalRole !== undefined && change.globalRole !== "superuser"));
  if (losing && otherEnabledSuperusers === 0)
    throw new DomainError("conflict", 409, "Нельзя отключить или понизить последнего суперпользователя");
}
