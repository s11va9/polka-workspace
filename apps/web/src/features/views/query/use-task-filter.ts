import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { QuerySpec } from "@polka/contracts";
import { client } from "../../../api.js";

export function useTaskFilter(projectId: string, boardId: string, spec: QuerySpec, grouped: boolean) {
  const [effectiveSpec, setEffectiveSpec] = useState(spec);
  useEffect(() => {
    const t = setTimeout(() => setEffectiveSpec(spec), 200);
    return () => clearTimeout(t);
  }, [spec]);
  const filtered =
    effectiveSpec.all.length > 0 ||
    effectiveSpec.any.length > 0 ||
    effectiveSpec.sort.field !== "rank" ||
    effectiveSpec.sort.direction !== "asc";
  const totalQuery = useQuery({
    queryKey: ["task-query", projectId, boardId, grouped ? "grouped" : "total", effectiveSpec],
    queryFn: () =>
      client.queryTasks(projectId, {
        boardId,
        spec: effectiveSpec,
        ...(grouped ? { limit: 100, groupByColumn: true } : { limit: 1 }),
      }),
    enabled: filtered && !!boardId,
    refetchInterval: [...effectiveSpec.all, ...effectiveSpec.any].some((p) => p.kind === "sprint")
      ? 60000
      : false,
  });
  return { effectiveSpec, filtered, totalQuery };
}
