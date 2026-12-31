import { DomainError } from "@polka/kernel";
export const PAGE_MAX_DEPTH = 16,
  PAGE_MAX_SUBTREE = 1000,
  PAGE_MAX_SCOPE = 10000;
export const pageNotFound = () => new DomainError("not_found", 404, "Страница не найдена");
export const pageConflict = (message: string) => new DomainError("structure_conflict", 409, message);
