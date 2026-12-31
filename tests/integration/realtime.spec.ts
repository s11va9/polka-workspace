import { it, expect } from "vitest";
import { WebSocket } from "ws";
import { token, create, waitFor, apiURL } from "../helpers.js";
async function connect(jwt: string, events: string[]) {
  const socket = new WebSocket(apiURL.replace("http", "ws") + "/api/v1/events");
  await new Promise<void>((resolve, reject) => {
    socket.on("open", () => socket.send(JSON.stringify({ token: jwt })));
    socket.on("error", reject);
    socket.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as { type: string; event?: { aggregateId: string } };
      if (m.type === "ready") resolve();
      if (m.event) events.push(m.event.aggregateId);
    });
  });
  return socket;
}
it("delivers a committed change to a second client without leaking it to another project", async () => {
  const [alice, bob, eve] = await Promise.all([token("alice"), token("bob"), token("eve")]);
  const visible: string[] = [],
    hidden: string[] = [];
  const sockets = await Promise.all([connect(bob, visible), connect(eve, hidden)]);
  try {
    const task = await create(alice);
    await waitFor(async () => visible.includes(task.id));
    expect(hidden.includes(task.id)).toBe(false);
  } finally {
    for (const s of sockets) s.close();
  }
});
