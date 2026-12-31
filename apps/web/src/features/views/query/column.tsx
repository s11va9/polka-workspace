import { tr } from "@polka/ui/locale";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import type { BoardSnapshot, Project, Task, QuerySpec, NumberTotal } from "@polka/contracts";
import type { ReactNode } from "react";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client } from "../../../api.js";
type ColumnCursor = { before?: string; after?: string } | undefined;
export function ColumnPage({
  column,
  boardId,
  version,
  render,
}: {
  column: BoardSnapshot["columns"][number];
  boardId: string;
  version: number;
  render: (task: Task) => ReactNode;
}) {
  const q = useInfiniteQuery({
    queryKey: ["board-column", boardId, column.id, version, column.previousCursor],
    // A one-off jump should never retain hundreds of expanded neighbours in
    // the cache for every visited card.
    ...(column.previousCursor ? { gcTime: 0 } : {}),
    initialPageParam: undefined as ColumnCursor,
    initialData: {
      pages: [
        {
          tasks: column.tasks,
          nextCursor: column.nextCursor,
          ...(column.previousCursor ? { previousCursor: column.previousCursor } : {}),
        },
      ],
      pageParams: [undefined],
    },
    queryFn: ({ pageParam }) =>
      client.columnPage(boardId, column.id, version, pageParam?.after, pageParam?.before),
    getNextPageParam: (p): ColumnCursor => (p.nextCursor ? { after: p.nextCursor } : undefined),
    getPreviousPageParam: (p): ColumnCursor => (p.previousCursor ? { before: p.previousCursor } : undefined),
    enabled: false,
  });
  return (
    <div className="board-column-tasks" tabIndex={0} aria-label={tr("Задачи: {0}", column.name)}>
      {q.hasPreviousPage && (
        <Button variant="ghost" disabled={q.isFetching} onClick={() => void q.fetchPreviousPage()}>
          {tr("Предыдущие задачи")}
        </Button>
      )}
      {q.data?.pages.flatMap((p) => p.tasks).map(render)}
      {q.isError && <p role="alert">{tr("Порядок изменился или данные недоступны. Обновите доску.")}</p>}
      {q.hasNextPage && (
        <Button variant="ghost" disabled={q.isFetching} onClick={() => void q.fetchNextPage()}>
          {tr("Ещё задачи")}
        </Button>
      )}
    </div>
  );
}

export function FilteredColumn({
  page,
  project,
  boardId,
  columnId,
  spec,
  render,
  header,
}: {
  page: Awaited<ReturnType<typeof client.queryTasks>> | undefined;
  project: Project;
  boardId: string;
  columnId: string;
  spec: QuerySpec;
  render: (t: Task) => ReactNode;
  header: (stats?: {
    total: number;
    checklistDone: number;
    checklistTotal: number;
    numberTotals?: NumberTotal[] | undefined;
  }) => ReactNode;
}) {
  const cache = useQueryClient();
  const first = page?.tasks.filter((task) => task.columnId === columnId) ?? [];
  const stats = page?.columnStats?.find((item) => item.columnId === columnId);
  const key = ["task-query", project.id, boardId, columnId, spec, page?.revision, stats?.nextCursor];
  const q = useInfiniteQuery({
    queryKey: key,
    enabled: false,
    initialPageParam: stats?.nextCursor ?? undefined,
    queryFn: ({ pageParam }) =>
      client.queryTasks(project.id, { boardId, columnId, spec, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  });
  const more = q.data ? q.hasNextPage : first.length < (stats?.total ?? 0);
  return (
    <>
      {header(
        page
          ? {
              total: stats?.total ?? 0,
              checklistDone: stats?.checklistDone ?? 0,
              checklistTotal: stats?.checklistTotal ?? 0,
              numberTotals: page.numberTotals?.filter((item) => item.columnId === columnId),
            }
          : undefined,
      )}
      <div className="board-column-tasks" tabIndex={0} aria-label={tr("Задачи по фильтру")}>
        {first.map(render)}
        {q.data?.pages.flatMap((part) => part.tasks).map(render)}
        {q.isError && (
          <p role="alert">
            {tr("Список изменился или недоступен.")}{" "}
            <Button
              variant="ghost"
              onClick={() => void cache.resetQueries({ queryKey: ["task-query", project.id, boardId] })}
            >
              {tr("Обновить")}
            </Button>
          </p>
        )}
        {page && !stats && <p className="shell-column-empty">{tr("Нет задач по фильтру")}</p>}
        {!q.isError && more && (
          <Button variant="ghost" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
            {first.length || q.data ? tr("Ещё задачи") : tr("Показать задачи ({0})", stats?.total)}
          </Button>
        )}
      </div>
    </>
  );
}
