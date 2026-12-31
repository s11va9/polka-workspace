import { DomainError, type Actor } from "@polka/kernel";
// F-006: every internal employee may start a project on their own shelf; external accounts may not.
export function assertCanCreateProject(actor: Actor) {
  if (actor.accountType !== "internal")
    throw new DomainError("forbidden", 403, "Внешние учётные записи не создают проекты");
}
// An archived project is read-only until it is restored.
export function assertProjectChange(
  archived: boolean,
  change: { name?: string | undefined; archived?: boolean | undefined },
) {
  if (archived && change.name !== undefined && change.archived !== false)
    throw new DomainError("conflict", 409, "Проект в архиве: сначала восстановите его");
}
