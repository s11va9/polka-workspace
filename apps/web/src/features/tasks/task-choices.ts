import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { QuerySpec } from "@polka/contracts";
import { client } from "../../api.js";

export function useChoiceSearch() {
  const [input, setInput] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), 200);
    return () => clearTimeout(timer);
  }, [input]);
  return { input, setInput, term, settling: term !== input.trim() };
}

export function useTaskChoices(projectId: string, term: string, enabled: boolean) {
  const spec: QuerySpec = {
    all: [],
    any: term
      ? [
          { kind: "text", field: "title", op: "contains", value: term },
          { kind: "text", field: "key", op: "contains", value: term },
        ]
      : [],
    sort: { field: "updatedAt", direction: "desc" },
  };
  return useInfiniteQuery({
    queryKey: ["task-query", projectId, "choices", term],
    enabled: enabled && !!projectId,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.queryTasks(projectId, { spec, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}
