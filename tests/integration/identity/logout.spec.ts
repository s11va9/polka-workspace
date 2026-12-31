import { it, expect, afterAll } from "vitest";
import { WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { pool } from "@polka/db";
import {
  apiURL,
  request,
  waitFor,
  FIXTURES,
  scratchProject,
  dropScratchProject,
  collab,
  persisted,
  insertDocumentProbe,
} from "../../helpers.js";
import { passwordSession, logout } from "../../keycloak-admin.js";
afterAll(() => pool.end());
async function events(token: string) {
  const socket = new WebSocket(apiURL.replace("http", "ws") + "/api/v1/events");
  const closed = new Promise<number>((resolve) => socket.on("close", (code) => resolve(code)));
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => socket.send(JSON.stringify({ token })));
    socket.on("message", (raw) => {
      if ((JSON.parse(raw.toString()) as { type: string }).type === "ready") resolve();
    });
    socket.on("error", reject);
  });
  return { socket, closed };
}
// F-005 / S-1: ending the Keycloak session revokes that session's tokens at once, not after expiry.
it("logout revokes the same access token for API, realtime and documents", async () => {
  const scratch = await scratchProject([[FIXTURES.bob, "member"]]);
  const session = await passwordSession("bob");
  const realtime = await events(session.access);
  const document = collab(session.access, scratch.pageId);
  const dropped = new Promise<void>((resolve) => document.provider.on("close", () => resolve()));
  try {
    expect((await request("/api/v1/me", session.access)).status).toBe(200);
    await waitFor(async () => document.provider.isSynced);
    expect((await logout(session.refresh)).status).toBe(204);
    await waitFor(async () => (await request("/api/v1/me", session.access)).status === 401, 5000);
    expect(await realtime.closed).toBe(1008);
    const marker = "after-logout-" + randomUUID();
    insertDocumentProbe(document.document, marker);
    await dropped;
    expect((await persisted(scratch.pageId)).getXmlFragment("default").toString()).not.toContain(marker);
    // A new document connection with the revoked token is refused at authentication.
    const again = collab(session.access, scratch.pageId);
    try {
      await new Promise<void>((resolve) => again.provider.on("authenticationFailed", () => resolve()));
    } finally {
      again.close();
    }
    const other = await passwordSession("bob");
    expect((await request("/api/v1/me", other.access)).status).toBe(200);
  } finally {
    realtime.socket.close();
    document.close();
    await dropScratchProject(scratch.projectId);
  }
});
it("rejects tokens that are not signed logout tokens and revokes nothing", async () => {
  const session = await passwordSession("alice");
  const post = (token: string) =>
    fetch(apiURL + "/api/v1/auth/backchannel-logout", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ logout_token: token }),
    });
  expect((await post("not-a-jwt")).status).toBe(400);
  expect((await post(session.access)).status).toBe(400);
  expect((await request("/api/v1/me", session.access)).status).toBe(200);
  const revoked = await pool.query("SELECT 1 FROM revoked_sessions WHERE sid=$1", [session.sid]);
  expect(revoked.rowCount).toBe(0);
});
