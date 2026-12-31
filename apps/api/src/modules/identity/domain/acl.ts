import { DomainError } from "@polka/kernel";
import type { MemberDeny, MemberGrant, ProjectRole } from "@polka/contracts";
// Membership rules (docs/evidence/S01/roles-decision.md). Pure functions over already loaded state.
export type MembershipState = {
  role: ProjectRole;
  granted: MemberGrant[];
  denied: MemberDeny[];
  position: string | null;
};
export type MembershipChange = {
  role?: ProjectRole | undefined;
  granted?: MemberGrant[] | undefined;
  denied?: MemberDeny[] | undefined;
  position?: string | null | undefined;
};
// Grants and denials refine the member role only; a manager has everything, a guest nothing.
export function nextMembership(
  current: MembershipState,
  change: MembershipChange,
  profilePosition: string | null,
): MembershipState {
  const role = change.role ?? current.role;
  if (role !== "member" && (change.granted?.length || change.denied?.length))
    throw new DomainError("validation_error", 400, "Отдельные права настраиваются только участнику");
  // The person's own position wins: the manager fills it in only while the profile has none.
  if (change.position && profilePosition)
    throw new DomainError("conflict", 409, "Должность уже указана сотрудником в профиле");
  const unique = <T>(values: T[]) => [...new Set(values)].sort() as T[];
  return {
    role,
    granted:
      role === "member" ? unique(change.granted ?? (current.role === "member" ? current.granted : [])) : [],
    denied:
      role === "member" ? unique(change.denied ?? (current.role === "member" ? current.denied : [])) : [],
    position: change.position === undefined ? current.position : change.position,
  };
}
// A project always keeps an active manager while one exists: the last one cannot step down or leave.
// Disabled accounts do not count; when none is left, an administrator assigns one from the members.
export function assertManagerRemains(
  target: { role: ProjectRole; active: boolean },
  next: ProjectRole | null,
  otherActiveManagers: number,
) {
  if (target.role === "manager" && target.active && next !== "manager" && otherActiveManagers === 0)
    throw new DomainError("conflict", 409, "В проекте должен остаться хотя бы один активный руководитель");
}
