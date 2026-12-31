import { transaction } from "@polka/db";
import { DomainError, type Actor } from "@polka/kernel";
import { lockActor, lockSession, readableProjects } from "@polka/identity-port";
import { SearchResultSchema, type SearchQuery } from "@polka/contracts";
import { querySearch } from "../infrastructure/search.repository.js";
export async function search(actor: Actor, input: SearchQuery) {
  return transaction(async (c) => {
    const current = await lockActor(c, actor);
    const scopes = await readableProjects(current, c);
    if (input.projectId && !scopes.has(input.projectId))
      throw new DomainError("not_found", 404, "Проект недоступен");
    await lockSession(c, actor);
    await c.query("SET LOCAL statement_timeout='3s'");
    try {
      const result = await querySearch(
        c,
        current,
        input,
        input.projectId ? [input.projectId] : [...scopes.keys()],
      );
      return SearchResultSchema.parse(result);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "57014")
        throw new DomainError("search_timeout", 503, "Поиск занял слишком много времени. Уточните запрос.");
      throw error;
    }
  });
}
