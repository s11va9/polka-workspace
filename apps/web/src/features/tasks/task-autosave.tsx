import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { onlineManager, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import {
  Id,
  Version,
  UpdateTaskSchema,
  z,
  type Project,
  type TaskCard,
  type TaskLifecycleCommand,
  type UpdateTask,
} from "@polka/contracts";
import { ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import type { LinkDraft } from "./links.js";

type Edit = UpdateTask["payload"];
export type CardDraft = {
  edits: Edit;
  links?: LinkDraft | undefined;
  lifecycle?: TaskLifecycleCommand | undefined;
  dateInput?: { startDate?: string | undefined; dueDate?: string | undefined } | undefined;
  descriptionInput?: object | null | undefined;
  invalidDescription?: boolean | undefined;
  baseVersion?: number | undefined;
  pending?: UpdateTask | undefined;
  conflict?: boolean | undefined;
  assigneesBlocked?: boolean | undefined;
  saved?: boolean | undefined;
  issue?: { message: string; retryable: boolean; fingerprint: string } | undefined;
};
export type CardDrafts = Record<string, CardDraft>;
type SetDrafts = Dispatch<SetStateAction<CardDrafts>>;

const draftEdits = z.object({
  ...UpdateTaskSchema.shape.payload.shape,
  title: z.string().max(200).optional(),
});
const reloadDraftSchema = z
  .object({
    edits: draftEdits,
    dateInput: z.object({ startDate: z.string().optional(), dueDate: z.string().optional() }).optional(),
    descriptionInput: z.object({}).passthrough().nullable().optional(),
    invalidDescription: z.boolean().optional(),
    baseVersion: Version.optional(),
    pending: z.object({ commandId: Id, expectedVersion: Version, payload: draftEdits }).optional(),
    command: z.object({ fingerprint: z.string(), id: Id }).optional(),
    conflict: z.boolean().optional(),
    assigneesBlocked: z.boolean().optional(),
  })
  .transform(({ command, ...draft }) => {
    // Preserve the identity of a manual save whose reply was lost before upgrading.
    if (command && !draft.pending) {
      try {
        const snapshot = z.tuple([Version, draftEdits]).parse(JSON.parse(command.fingerprint));
        draft.pending = { commandId: command.id, expectedVersion: snapshot[0], payload: snapshot[1] };
      } catch {
        /* Older drafts without a usable command still retain their edits and base version. */
      }
    }
    return draft;
  });
const envelope = z.object({ expiresAt: z.number(), drafts: z.record(Id, reloadDraftSchema) });

export function hasCardEdits(draft: CardDraft) {
  return Object.keys(draft.edits).length > 0 || draft.descriptionInput !== undefined || !!draft.dateInput;
}

export function useCardDrafts(actor: string) {
  const key = "polka.task-drafts.reload." + actor;
  const [drafts, setDrafts] = useState<CardDrafts>(() => {
    try {
      const restored = envelope.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
      if (restored.success && restored.data.expiresAt > Date.now()) return restored.data.drafts;
    } catch {
      /* The open workspace also holds the draft in memory. */
    }
    return {};
  });
  useEffect(() => {
    const pending = Object.fromEntries(Object.entries(drafts).filter(([, draft]) => hasCardEdits(draft)));
    const preserve = (event?: Event) => {
      try {
        if (Object.keys(pending).length)
          sessionStorage.setItem(
            key,
            JSON.stringify({ expiresAt: Date.now() + 15 * 60_000, drafts: pending }),
          );
        else sessionStorage.removeItem(key);
      } catch {
        if (event?.type === "beforeunload" && Object.keys(pending).length) {
          event.preventDefault();
          (event as BeforeUnloadEvent).returnValue = "";
        }
      }
    };
    preserve();
    if (!Object.keys(pending).length) return;
    window.addEventListener("beforeunload", preserve);
    window.addEventListener("pagehide", preserve);
    return () => {
      window.removeEventListener("beforeunload", preserve);
      window.removeEventListener("pagehide", preserve);
    };
  }, [drafts, key]);
  return [drafts, setDrafts] as const;
}

const subscribeOnline = (notify: () => void) => onlineManager.subscribe(notify);
export const useTaskOnline = () => useSyncExternalStore(subscribeOnline, () => navigator.onLine);

export function publishTask(cache: QueryClient, updated: TaskCard, changes?: Edit) {
  const refs = [updated.id, updated.key];
  // An older GET or idempotent replay may arrive after realtime has already supplied a newer card.
  let newest = updated;
  for (const ref of refs) {
    const cached = cache.getQueryData<TaskCard>(["task-card", ref]);
    if (cached && cached.version > newest.version) newest = cached;
  }
  for (const ref of refs) {
    void cache.cancelQueries({ queryKey: ["task-card", ref], exact: true }, { revert: false });
    cache.setQueryData(["task-card", ref], newest);
  }
  if (!changes) {
    void cache.invalidateQueries({ queryKey: ["my-work"] });
    return;
  }
  // The response is already the authoritative card. Refresh only lists this edit can affect.
  if (updated.boardId) {
    void cache.invalidateQueries({ queryKey: ["board", updated.boardId] });
    void cache.invalidateQueries({ queryKey: ["boards", updated.projectId], refetchType: "none" });
  }
  void cache.invalidateQueries({ queryKey: ["task-query", updated.projectId] });
  void cache.invalidateQueries({ queryKey: ["task-history", updated.id] });
  if (Object.keys(changes).some((key) => key !== "description"))
    void cache.invalidateQueries({ queryKey: ["my-work"] });
  if ("title" in changes) void cache.invalidateQueries({ queryKey: ["personal"] });
}

function acknowledge(draft: CardDraft, sent: UpdateTask, updated: TaskCard): CardDraft {
  const edits = { ...draft.edits };
  const next = { ...draft, edits, pending: undefined, issue: undefined };
  for (const [key, value] of Object.entries(sent.payload)) {
    if (key === "fields" && edits.fields) {
      const fields = { ...edits.fields };
      for (const [id, sentValue] of Object.entries(sent.payload.fields ?? {}))
        if (JSON.stringify(fields[id]) === JSON.stringify(sentValue)) delete fields[id];
      if (Object.keys(fields).length) edits.fields = fields;
      else delete edits.fields;
    } else if (JSON.stringify(edits[key as keyof Edit]) === JSON.stringify(value)) {
      delete edits[key as keyof Edit];
      if (key === "description" && !next.invalidDescription) delete next.descriptionInput;
    }
  }
  next.baseVersion = hasCardEdits(next) ? updated.version : undefined;
  next.saved = true;
  return next;
}

export function TaskDraftAutosaves({
  drafts,
  setDrafts,
  projects,
  openRef,
  onOpen,
}: {
  drafts: CardDrafts;
  setDrafts: SetDrafts;
  projects: Project[];
  openRef: string | null;
  onOpen: (ref: string) => void;
}) {
  return (
    <div className="task-draft-alerts">
      {Object.entries(drafts)
        .filter(([, draft]) => hasCardEdits(draft))
        .map(([id, draft]) => (
          <TaskDraftWriter key={id} {...{ id, draft, setDrafts, projects, openRef, onOpen }} />
        ))}
    </div>
  );
}

function TaskDraftWriter({
  id,
  draft,
  setDrafts,
  projects,
  openRef,
  onOpen,
}: {
  id: string;
  draft: CardDraft;
  setDrafts: SetDrafts;
  projects: Project[];
  openRef: string | null;
  onOpen: (ref: string) => void;
}) {
  const cache = useQueryClient();
  const online = useTaskOnline();
  const inFlight = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const query = useQuery({
    queryKey: ["task-card", id],
    queryFn: () => client.task(id),
    initialData: () =>
      cache.getQueriesData<TaskCard>({ queryKey: ["task-card"] }).find(([, value]) => value?.id === id)?.[1],
    staleTime: 30_000,
  });
  const card = query.data;
  const project = projects.find((entry) => entry.id === card?.projectId);
  const writable = Boolean(
    project && !project.archived && card && !card.archived && !card.deleted && !card.boardArchived,
  );
  const canEdit = writable && project!.capabilities.includes("edit_fields");
  const canStatus = writable && project!.capabilities.includes("change_status");
  useEffect(() => {
    const reconnect = () =>
      setDrafts((current) =>
        current[id]?.issue?.retryable ? { ...current, [id]: { ...current[id]!, issue: undefined } } : current,
      );
    window.addEventListener("online", reconnect);
    return () => window.removeEventListener("online", reconnect);
  }, [id, setDrafts]);
  useEffect(() => {
    if (!online || !card || !writable || draft.conflict || inFlight.current || draft.issue?.retryable) return;
    const permits = (key: string) => (key === "status" ? canStatus : canEdit);
    const payload = Object.fromEntries(
      Object.entries(draft.edits).filter(
        ([key]) =>
          permits(key) &&
          !(key === "assigneeIds" && draft.assigneesBlocked) &&
          !(key === "description" && draft.invalidDescription) &&
          !((key === "startDate" || key === "dueDate") && draft.dateInput?.[key] !== undefined),
      ),
    );
    const fingerprint = JSON.stringify([draft.baseVersion, payload]);
    const change = (update: (held: CardDraft) => CardDraft) =>
      setDrafts((current) => (current[id] ? { ...current, [id]: update(current[id]!) } : current));
    if (draft.pending && Object.keys(draft.pending.payload).some((key) => !permits(key))) {
      // A lost reply might still represent a committed write. The next command must keep the old base.
      change((held) => ({ ...held, pending: undefined }));
      return;
    }
    if ((!draft.pending && !Object.keys(payload).length) || draft.issue?.fingerprint === fingerprint) return;
    if (!draft.baseVersion && !draft.pending) {
      change((held) => ({ ...held, conflict: true }));
      return;
    }
    const timer = window.setTimeout(
      async () => {
        const sent = draft.pending ?? {
          commandId: crypto.randomUUID(),
          expectedVersion: draft.baseVersion!,
          payload,
        };
        const parsed = UpdateTaskSchema.safeParse(sent);
        if (!parsed.success) {
          const message = parsed.error.issues.some((i) => i.path.includes("title"))
            ? tr("Введите название задачи одной строкой.")
            : tr("Проверьте значения полей задачи.");
          change((held) => ({
            ...held,
            pending: undefined,
            issue: { message, retryable: false, fingerprint },
          }));
          return;
        }
        inFlight.current = true;
        change((held) => ({ ...held, pending: sent, issue: undefined }));
        try {
          const updated = await client.updateTask(id, JSON.parse(JSON.stringify(parsed.data)));
          if (!mounted.current) return;
          publishTask(cache, updated, sent.payload);
          change((held) => acknowledge(held, sent, updated));
        } catch (error) {
          if (!mounted.current) return;
          if (
            error instanceof ApiError &&
            error.code === "assignee_unavailable" &&
            sent.payload.assigneeIds
          ) {
            change((held) => ({
              ...held,
              pending: undefined,
              assigneesBlocked:
                JSON.stringify(held.edits.assigneeIds) === JSON.stringify(sent.payload.assigneeIds),
            }));
            void cache.invalidateQueries({ queryKey: ["members", card.projectId] });
          } else if (error instanceof ApiError && error.status === 409 && error.code === "conflict") {
            change((held) => ({ ...held, conflict: true, pending: undefined, issue: undefined }));
            for (const ref of [id, card.key])
              void cache.invalidateQueries({ queryKey: ["task-card", ref], exact: true });
          } else {
            const retryable = !(error instanceof ApiError) || error.status >= 500 || error.status === 429;
            const message = explain(
              error,
              tr("Не удалось сохранить изменения. Ваш ввод сохранён в черновике."),
            );
            change((held) => ({
              ...held,
              pending: retryable ? sent : undefined,
              issue: { message, retryable, fingerprint },
            }));
            if (error instanceof ApiError && error.status === 403)
              void cache.invalidateQueries({ queryKey: ["projects"] });
          }
        } finally {
          inFlight.current = false;
        }
      },
      draft.pending ? 0 : 650,
    );
    return () => window.clearTimeout(timer);
  }, [
    cache,
    id,
    card?.id,
    card?.key,
    card?.projectId,
    writable,
    canEdit,
    canStatus,
    online,
    draft,
    setDrafts,
  ]);

  const hiddenIssue =
    draft.conflict ||
    draft.assigneesBlocked ||
    draft.issue ||
    draft.invalidDescription ||
    draft.dateInput ||
    !online ||
    query.isError ||
    (card && !Object.keys(draft.edits).some((key) => (key === "status" ? canStatus : canEdit)));
  if (openRef === id || openRef === card?.key || !hiddenIssue) return null;
  return (
    <div className="task-draft-alert" role="status">
      <span>
        {card?.key ?? tr("Задача")} {tr("· Изменения в черновике")}
      </span>
      <Button variant="ghost" onClick={() => onOpen(id)}>
        {tr("Открыть задачу")}
      </Button>
    </div>
  );
}
