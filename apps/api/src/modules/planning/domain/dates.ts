import type { CalendarQuery, QueryRequest } from "@polka/contracts";

// Older API clients request an inclusive overlap by omitting display.
export function calendarTaskQuery(input: CalendarQuery) {
  const request: QueryRequest = {
    ...(input.boardId ? { boardId: input.boardId } : {}),
    ...(input.cursor ? { cursor: input.cursor } : {}),
    limit: input.limit ?? 100,
    spec: input.spec,
  };
  return {
    request,
    window: { from: input.from, to: input.to, display: input.display ?? "span" },
  };
}
