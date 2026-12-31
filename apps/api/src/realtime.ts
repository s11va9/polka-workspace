import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "node:http";
import { Client } from "pg";
import { EventSchema, PresenceCommandSchema, z } from "@polka/contracts";
import type { Actor } from "@polka/kernel";
import {
  authenticate,
  realtimeRecipients,
  realtimeActorKey,
  SESSION_REVOKED_CHANNEL,
  USER_DISABLED_CHANNEL,
} from "@polka/identity-port";
// Closes this process's sockets of a revoked OIDC session or a disabled account; other API
// processes learn it via NOTIFY.
let closeMatching: (match: (actor: Actor) => boolean) => void = () => undefined;
export function revokeRealtimeSession(sid: string) {
  closeMatching((actor) => actor.sessionId === sid);
}
export function disconnectUser(userId: string) {
  closeMatching((actor) => actor.id === userId);
}
const scopeQueries = new Map<string, number>();
const metrics = { recipientQueries: 0, deliveries: 0, connections: 0, backpressureCloses: 0 };
export function realtimeStats() {
  return { ...metrics, scopeQueries: Object.fromEntries(scopeQueries) };
}
export async function attachRealtime(server: Server) {
  const sockets = new Map<WebSocket, Actor>();
  type Scope = { userScope: boolean; allowed: Set<string>; at: number };
  const scopes = new Map<string, Scope>();
  const alive = new Map<WebSocket, boolean>();
  const presence = new Map<WebSocket, { scopeId: string; at: number }>();
  const needsRoster = new Set<WebSocket>();
  const rosterSignatures = new Map<string, string>();
  const publishing = new Map<string, ReturnType<typeof setTimeout>>();
  const scopeChecks = new Map<string, Promise<Set<string>>>();
  const PRESENCE_TTL = 45000;
  // One selection per socket; a scope burst is coalesced before the batched authorization.
  function removePresence(socket: WebSocket) {
    const prior = presence.get(socket);
    presence.delete(socket);
    needsRoster.delete(socket);
    if (prior) schedulePresence(prior.scopeId);
  }
  function publishRoster(scopeId: string, allowed: Set<string>) {
    const joined = [...presence].filter(
      ([socket, value]) =>
        value.scopeId === scopeId &&
        sockets.has(socket) &&
        socket.readyState === WebSocket.OPEN &&
        Date.now() - value.at <= PRESENCE_TTL &&
        allowed.has(realtimeActorKey(sockets.get(socket)!)),
    );
    const userIds = [...new Set(joined.map(([socket]) => sockets.get(socket)!.id))].sort();
    const signature = userIds.join(",");
    const changed = rosterSignatures.get(scopeId) !== signature;
    if (joined.length) rosterSignatures.set(scopeId, signature);
    else rosterSignatures.delete(scopeId);
    for (const [socket] of joined) {
      if (changed || needsRoster.has(socket))
        send(socket, { type: "presence", scopeId, userIds: userIds.slice(0, 200), total: userIds.length });
      needsRoster.delete(socket);
    }
  }
  function schedulePresence(scopeId: string) {
    if (stopping || publishing.has(scopeId)) return;
    publishing.set(
      scopeId,
      setTimeout(() => {
        publishing.delete(scopeId);
        const member = [...presence].find(
          ([socket, value]) => value.scopeId === scopeId && sockets.has(socket),
        );
        if (!member) {
          rosterSignatures.delete(scopeId);
          return;
        }
        void recipients(scopeId, false)
          .then((allowed) => publishRoster(scopeId, allowed))
          .catch(() => {
            for (const [socket, value] of presence)
              if (value.scopeId === scopeId) socket.close(1012, "Reconnect and refresh");
          });
      }, 25),
    );
  }
  const actors = () => [
    ...new Map(
      [...sockets.values()].filter((a) => a.expiresAt > Date.now()).map((a) => [realtimeActorKey(a), a]),
    ).values(),
  ];
  const send = (socket: WebSocket, message: unknown) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 2 * 1024 * 1024) {
      metrics.backpressureCloses++;
      socket.close(1013, "Reconnect and refresh");
      return;
    }
    socket.send(JSON.stringify(message));
  };
  function recipients(scopeId: string, userScope: boolean, activity = true) {
    // Serialize checks within the scope: an older query cannot overwrite a newer revocation.
    const priorCheck = scopeChecks.get(scopeId);
    const check = (priorCheck ?? Promise.resolve(new Set<string>()))
      .catch(() => new Set<string>())
      .then(async () => {
        const candidates = actors();
        metrics.recipientQueries++;
        scopeQueries.set(scopeId, (scopeQueries.get(scopeId) ?? 0) + 1);
        if (scopeQueries.size > 128) scopeQueries.delete(scopeQueries.keys().next().value!);
        const allowed = candidates.length
          ? await realtimeRecipients(candidates, scopeId, userScope)
          : new Set<string>();
        const prior = scopes.get(scopeId);
        for (const [socket, actor] of sockets) {
          const selected = presence.get(socket)?.scopeId === scopeId;
          if (
            !allowed.has(realtimeActorKey(actor)) &&
            (selected || prior?.allowed.has(realtimeActorKey(actor)))
          ) {
            send(socket, { type: "scope_revoked", scopeId });
            if (selected) {
              presence.delete(socket);
              needsRoster.delete(socket);
            }
          }
        }
        scopes.set(scopeId, { userScope, allowed, at: activity ? Date.now() : (prior?.at ?? Date.now()) });
        if (scopes.size > 2048) scopes.delete(scopes.keys().next().value!);
        return allowed;
      });
    scopeChecks.set(scopeId, check);
    void check
      .finally(() => {
        if (scopeChecks.get(scopeId) === check) scopeChecks.delete(scopeId);
      })
      .catch(() => undefined);
    return check;
  }
  closeMatching = (match) => {
    for (const [socket, actor] of sockets) if (match(actor)) socket.close(1008, "Session revoked");
  };
  const allowedOrigin = process.env.WEB_ORIGIN ?? "http://localhost:4173";
  let listener: Client | undefined,
    ready = false,
    stopping = false,
    retry: ReturnType<typeof setTimeout> | undefined;
  const wss = new WebSocketServer({
    server,
    path: "/api/v1/events",
    maxPayload: 16384,
    verifyClient: (info: { origin: string }) => !info.origin || info.origin === allowedOrigin,
  });
  wss.on("connection", (socket) => {
    alive.set(socket, true);
    socket.on("pong", () => alive.set(socket, true));
    const timeout = setTimeout(() => socket.close(1008, "Authentication required"), 5000);
    let queue = Promise.resolve(),
      pending = 0,
      windowAt = Date.now(),
      windowMessages = 0;
    socket.on("message", (raw) => {
      if (Date.now() - windowAt > 10000) {
        windowAt = Date.now();
        windowMessages = 0;
      }
      if (++windowMessages > 20 || ++pending > 8) {
        socket.close(1008, "Too many messages");
        return;
      }
      const text = raw.toString();
      queue = queue
        .then(async () => {
          if (socket.readyState !== WebSocket.OPEN) return;
          const actor = sockets.get(socket);
          if (!actor) {
            const input = z.strictObject({ token: z.string().min(1).max(8192) }).parse(JSON.parse(text));
            const verified = await authenticate(input.token);
            if (!ready) {
              socket.close(1012, "Reconnect and refresh");
              return;
            }
            if (socket.readyState !== WebSocket.OPEN) return;
            sockets.set(socket, verified);
            metrics.connections = sockets.size;
            clearTimeout(timeout);
            send(socket, { type: "ready" });
            return;
          }
          if (Date.now() >= actor.expiresAt) {
            socket.close(1008, "Session expired");
            return;
          }
          const input = PresenceCommandSchema.parse(JSON.parse(text));
          if (input.type === "presence_leave") {
            removePresence(socket);
            return;
          }
          const prior = presence.get(socket);
          if (prior?.scopeId !== input.scopeId) {
            removePresence(socket);
            presence.set(socket, { scopeId: input.scopeId, at: Date.now() });
            needsRoster.add(socket);
            schedulePresence(input.scopeId);
          } else {
            prior.at = Date.now();
            const scope = scopes.get(input.scopeId);
            if (scope) scope.at = Date.now();
            else schedulePresence(input.scopeId);
          }
        })
        .catch(() => socket.close(1008, "Invalid or unauthorized message"))
        .finally(() => {
          pending--;
        });
    });
    socket.on("error", () => socket.close());
    socket.on("close", () => {
      clearTimeout(timeout);
      removePresence(socket);
      alive.delete(socket);
      sockets.delete(socket);
      metrics.connections = sockets.size;
    });
  });
  function scheduleReconnect(candidate: Client) {
    if (listener !== candidate || stopping) return;
    ready = false;
    listener = undefined;
    for (const socket of sockets.keys()) socket.close(1012, "Reconnect and refresh");
    void candidate.end().catch(() => undefined);
    clearTimeout(retry);
    retry = setTimeout(() => void connect(), 1000);
  }
  async function connect() {
    if (stopping) return;
    const candidate = new Client({
      connectionString: process.env.DATABASE_URL,
      application_name: "polka-realtime",
    });
    listener = candidate;
    candidate.on("error", () => scheduleReconnect(candidate));
    candidate.on("notification", async (n) => {
      if (n.channel === SESSION_REVOKED_CHANNEL) {
        if (n.payload) revokeRealtimeSession(n.payload);
        return;
      }
      if (n.channel === USER_DISABLED_CHANNEL) {
        if (n.payload) disconnectUser(n.payload);
        return;
      }
      try {
        const event = EventSchema.parse(JSON.parse(n.payload ?? ""));
        // Every event performs one fresh batched authorization: even a lost membership hint cannot
        // leak a subsequent event. The bounded scope cache tracks revocations/presence separately.
        const userScope = [
          "export.requested",
          "export.cancelled",
          "export.ready",
          "personal.changed",
          "team.changed",
          "notification.changed",
          "page.personal_changed",
          "document.personal_updated",
        ].includes(event.eventType);
        const allowed = await recipients(event.scopeId, userScope);
        for (const [socket, actor] of sockets) {
          if (Date.now() > actor.expiresAt) {
            socket.close(1008, "Session expired");
            continue;
          }
          if (actor.organizationId === event.organizationId && allowed.has(realtimeActorKey(actor))) {
            send(socket, { type: "event", event });
            metrics.deliveries++;
          }
        }
        if (!userScope) publishRoster(event.scopeId, allowed);
      } catch {
        console.error("realtime_delivery_failed");
        for (const socket of sockets.keys()) socket.close(1012, "Reconnect and refresh");
      }
    });
    try {
      await candidate.connect();
      await candidate.query("LISTEN polka_events");
      await candidate.query("LISTEN " + SESSION_REVOKED_CHANNEL);
      await candidate.query("LISTEN " + USER_DISABLED_CHANNEL);
      ready = true;
    } catch {
      scheduleReconnect(candidate);
    }
  }
  await connect();
  let checking = false;
  const permissionTimer = setInterval(() => {
    if (checking || !ready || stopping) return;
    checking = true;
    void (async () => {
      try {
        for (const [socket, value] of presence)
          if (Date.now() - value.at > PRESENCE_TTL) removePresence(socket);
        for (const [id, scope] of scopes) {
          if (Date.now() - scope.at > 60000) {
            scopes.delete(id);
            continue;
          }
          const allowed = await recipients(id, scope.userScope, false);
          if (!scope.userScope) publishRoster(id, allowed);
        }
      } catch {
        for (const socket of sockets.keys()) socket.close(1012, "Reconnect and refresh");
      } finally {
        checking = false;
      }
    })();
  }, 5000);
  const liveness = setInterval(() => {
    for (const [socket, responsive] of alive) {
      if (!responsive) socket.terminate();
      else {
        alive.set(socket, false);
        if (socket.readyState === WebSocket.OPEN) socket.ping();
      }
    }
  }, 30000);
  const expiry = setInterval(() => {
    for (const [socket, actor] of sockets)
      if (Date.now() > actor.expiresAt) socket.close(1008, "Session expired");
  }, 10000);
  return async () => {
    stopping = true;
    clearInterval(expiry);
    clearInterval(liveness);
    clearInterval(permissionTimer);
    clearTimeout(retry);
    for (const timer of publishing.values()) clearTimeout(timer);
    for (const socket of sockets.keys()) socket.close(1001, "Shutdown");
    wss.close();
    await listener?.end();
  };
}
