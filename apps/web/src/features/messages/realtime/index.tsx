import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { EventSchema, PresenceFrameSchema, type BoardSnapshot, type DomainEvent } from "@polka/contracts";
import { getAccessToken } from "../../../api.js";
import { getRuntimeConfig } from "../../../runtime-config.js";
const reconnectKeys = [
  "page",
  "page-versions",
  "page-templates",
  "page-template",
  "page-children",
  "databases",
  "database",
  "database-records",
  "database-views",
  "database-view",
  "page-links",
  "page-files",
  "page-comments",
  "notifications",
  "notification-preferences",
  "notification-mutes",
  "boards",
  "board",
  "board-columns",
  "board-column",
  "task-query",
  "saved-views",
  "my-work",
  "personal",
  "tasks",
  "task-card",
  "task-structure",
  "time-active",
  "time-report",
  "work-templates",
  "work-template",
  "time-estimate",
  "milestone-reviews",
  "time-entries",
  "time-entry",
  "task-links",
  "task-history",
  "task-chat",
  "task-files",
  "task-recovery",
  "link-targets",
  "task-fields",
  "projects",
  "members",
  "teams",
  "team-contacts",
  "project-teams",
  "person",
  "project-summaries",
  "profile",
  "project-invitations",
  "my-invitations",
  "search",
  "exports",
];
const taskKeys = [
  "projects",
  "project-summaries",
  "boards",
  "board",
  "board-column",
  "board-columns",
  "task-query",
  "my-work",
  "personal",
  "tasks",
  "task-card",
  "task-structure",
  "task-links",
  "time-report",
  "task-history",
  "task-recovery",
  "link-targets",
  "page-links",
  "search",
  "notifications",
];
const scopedKeys = new Set([
  "boards",
  "board",
  "board-column",
  "board-columns",
  "task-query",
  "task-history",
  "task-card",
  "time-report",
]);
function affectedKeys(type: DomainEvent["eventType"]) {
  switch (type) {
    case "team.changed":
      return ["teams", "team-contacts", "project-teams", "person"];
    case "document.updated":
    case "document.personal_updated":
      return ["search"];
    case "task.milestone.reviewed":
      return ["milestone-reviews", "task-history"];
    case "task.created":
    case "task.updated":
      return taskKeys;
    case "message.created":
    case "message.edited":
    case "message.deleted":
    case "message.reacted":
      return ["task-chat", "task-card", "notifications", "search"];
    case "notification.changed":
      return ["notifications"];
    case "export.requested":
    case "export.cancelled":
    case "export.ready":
      return ["exports"];
    default:
      return reconnectKeys;
  }
}
export function useRealtime(scopeId: string | undefined, expiresAt: number | undefined) {
  const cache = useQueryClient();
  const currentScope = useRef(scopeId);
  const socketRef = useRef<WebSocket | null>(null);
  const readyRef = useRef(false);
  const [connection, setConnection] = useState<"connecting" | "ready" | "offline">("connecting");
  const [roster, setRoster] = useState<{ scopeId: string; userIds: string[]; total: number } | null>(null);
  useEffect(() => {
    currentScope.current = scopeId;
    setRoster(null);
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN && readyRef.current) {
      socket.send(JSON.stringify({ type: "presence_leave" }));
      if (scopeId) socket.send(JSON.stringify({ type: "presence", scopeId }));
    }
  }, [scopeId]);
  useEffect(() => {
    let socket: WebSocket | undefined,
      timer: ReturnType<typeof setTimeout> | undefined,
      stopped = false;
    const changed = new Set<string>();
    const changedProjects = new Set<string>();
    const changedTasks = new Set<string>();
    let attempts = 0;
    const retry = () => {
      const delay = Math.min(30000, 1000 * 2 ** Math.min(attempts++, 5));
      timer = setTimeout(() => void connect(), delay * (0.75 + Math.random() / 2));
    };
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      readyRef.current = false;
      setRoster(null);
    };
    const announce = () => {
      if (socket?.readyState === WebSocket.OPEN && readyRef.current && currentScope.current)
        socket.send(JSON.stringify({ type: "presence", scopeId: currentScope.current }));
    };
    const refresh = (keys: string[]) => {
      for (const key of keys) void cache.invalidateQueries({ queryKey: [key] });
    };
    const scheduleRefresh = (event: DomainEvent | null) => {
      const scopedTask = event?.eventType === "task.updated" || event?.eventType === "task.created";
      if (scopedTask) {
        changedProjects.add(event.scopeId);
        changedTasks.add(event.aggregateId);
      }
      for (const key of event ? affectedKeys(event.eventType) : reconnectKeys) {
        if (scopedTask && scopedKeys.has(key)) continue;
        changed.add(key);
      }
      refreshTimer ??= setTimeout(() => {
        refreshTimer = undefined;
        refresh([...changed]);
        if (changedProjects.size) {
          void cache.invalidateQueries({
            predicate: ({ queryKey, state }) => {
              const [kind, id] = queryKey;
              if (changed.has(String(kind))) return false;
              if (kind === "task-card") {
                const card = state.data as { id?: string } | undefined;
                return changedTasks.has(card?.id ?? String(id)) || !card;
              }
              if (kind === "task-history") return changedTasks.has(String(id));
              if (kind === "board" || kind === "board-column" || kind === "board-columns") {
                const snapshot = cache.getQueryData<BoardSnapshot>(["board", id]);
                return !snapshot || changedProjects.has(snapshot.board.projectId);
              }
              return (
                (kind === "boards" || kind === "task-query" || kind === "time-report") &&
                changedProjects.has(String(id))
              );
            },
          });
        }
        changed.clear();
        changedTasks.clear();
        changedProjects.clear();
      }, 80);
    };
    const connect = async () => {
      if (stopped) return;
      let token: string;
      try {
        token = await getAccessToken();
      } catch {
        if (!stopped) {
          setConnection("offline");
          retry();
        }
        return;
      }
      if (stopped) return;
      const candidate = new WebSocket(getRuntimeConfig().eventsURL);
      socket = candidate;
      socketRef.current = candidate;
      candidate.onopen = () => candidate.send(JSON.stringify({ token }));
      candidate.onmessage = (e) => {
        if (stopped || candidate !== socketRef.current) return;
        try {
          const message: unknown = JSON.parse(String(e.data));
          const presence = PresenceFrameSchema.safeParse(message);
          if (presence.success) {
            if (presence.data.scopeId === currentScope.current) setRoster(presence.data);
            return;
          }
          if (typeof message !== "object" || message === null || !("type" in message)) return;
          if (message.type === "ready") {
            attempts = 0;
            readyRef.current = true;
            setConnection("ready");
            announce();
            refresh(reconnectKeys);
            window.dispatchEvent(new Event("polka:realtime-ready"));
          } else if (message.type === "event") {
            const event = EventSchema.safeParse("event" in message ? message.event : null);
            scheduleRefresh(event.success ? event.data : null);
          } else if (message.type === "scope_revoked") {
            if ("scopeId" in message && message.scopeId === currentScope.current) setRoster(null);
            refresh(reconnectKeys);
          }
        } catch {
          /* Hints only invalidate authorized REST queries. */
        }
      };
      candidate.onclose = () => {
        if (!stopped && candidate === socketRef.current) {
          clear();
          setConnection("offline");
          retry();
        }
      };
    };
    void connect();
    const heartbeat = setInterval(announce, 15000);
    const visible = () => {
      if (document.visibilityState === "visible") announce();
    };
    document.addEventListener("visibilitychange", visible);
    const offline = () => {
      socket?.close();
      clear();
      setConnection("offline");
    };
    window.addEventListener("offline", offline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(refreshTimer);
      clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("offline", offline);
      if (socketRef.current === socket) {
        socketRef.current = null;
        readyRef.current = false;
      }
      socket?.close();
    };
  }, [cache, expiresAt]);
  const current = roster && roster.scopeId === scopeId ? roster : null;
  return { connection, userIds: current?.userIds ?? [], total: current?.total ?? 0 };
}
