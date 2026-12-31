import { it, expect, afterAll } from "vitest";
import { WebSocket } from "ws";
import { pool } from "@polka/db";
import { AdminUserSchema, AuditPageSchema, ProfileSchema } from "@polka/contracts";
import { apiURL, request, token, FIXTURES, withGlobalRole, command } from "../../helpers.js";
import { scratchAccount } from "../../keycloak-admin.js";
import { commitWhileWaiting } from "./locks.js";
afterAll(() => pool.end());
const version = async (id: string) =>
  (await pool.query<{ version: number }>("SELECT version FROM users WHERE id=$1", [id])).rows[0]!.version;
// F-005: people appear in the application at their first sign-in; global roles live in its database
// and are checked on every request; administrators manage accounts without seeing projects.
it("creates an ordinary internal account at the first sign-in of a Keycloak user", async () => {
  const account = await scratchAccount({ firstName: "Нина", lastName: "Первая" });
  try {
    const me = ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json());
    expect(me).toMatchObject({
      id: account.id,
      name: "Нина Первая",
      globalRole: "user",
      accountType: "internal",
      email: account.email,
      position: null,
    });
    const entries = await pool.query("SELECT actor_id,action FROM audit_log WHERE object_id=$1", [
      account.id,
    ]);
    expect(entries.rows).toEqual([{ actor_id: account.id, action: "user.provisioned" }]);
  } finally {
    await account.remove();
  }
});
it("lets a person set their own position with optimistic concurrency", async () => {
  const account = await scratchAccount();
  try {
    const before = ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json());
    const set = await request(
      "/api/v1/me",
      account.token,
      "PATCH",
      command({ position: " Инженер " }, before.version),
    );
    expect(set.status).toBe(200);
    expect(ProfileSchema.parse(await set.json()).position).toBe("Инженер");
    const stale = await request(
      "/api/v1/me",
      account.token,
      "PATCH",
      command({ position: null }, before.version),
    );
    expect(stale.status).toBe(409);
    const broken = await request(
      "/api/v1/me",
      account.token,
      "PATCH",
      command({ position: "a\nb" }, before.version + 1),
    );
    expect(broken.status).toBe(400);
  } finally {
    await account.remove();
  }
});
it("keeps the language private, versioned and independent of the person's position", async () => {
  const account = await scratchAccount();
  try {
    const read = async () => ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json());
    const patch = (body: unknown) => request("/api/v1/me", account.token, "PATCH", body);
    const before = await read();
    expect(before.language).toBe("auto");
    const hint = (body: unknown) => request("/api/v1/me/browser-language", account.token, "POST", body);
    for (const bad of [{ language: "auto" }, { language: "de" }, { language: "en", id: FIXTURES.alice }])
      expect((await hint(bad)).status).toBe(400);
    const stored = async () =>
      (await pool.query("SELECT browser_language FROM users WHERE id=$1", [account.id])).rows[0]
        .browser_language;
    for (const language of ["en", "en", "ru"]) {
      expect((await hint({ language })).status).toBe(200);
      expect(await stored()).toBe(language);
    }
    expect(await read()).toEqual(before);
    const change = command({ position: "Engineer", language: "zh-CN" }, before.version);
    expect((await patch(change)).status).toBe(200);
    expect((await patch(change)).status).toBe(200);
    const saved = await read();
    expect(saved).toMatchObject({ language: "zh-CN", position: "Engineer", version: before.version + 1 });
    expect((await hint({ language: "en" })).status).toBe(200);
    expect(await stored()).toBe("ru");
    expect(await read()).toEqual(saved);
    expect((await patch(command({ language: "ru" }, before.version))).status).toBe(409);
    for (const payload of [{}, { language: "xx" }, { language: "ru", id: FIXTURES.bob }])
      expect((await patch(command(payload, saved.version))).status).toBe(400);
    expect((await patch(command({ language: "en" }, saved.version))).status).toBe(200);
    const english = await read();
    expect(english).toMatchObject({ language: "en", position: "Engineer" });
    expect((await patch(command({ position: null }, english.version))).status).toBe(200);
    const cleared = await read();
    expect(cleared).toMatchObject({ language: "en", position: null });
    const person = await request("/api/v1/people/" + saved.id, account.token);
    expect(person.status).toBe(200);
    expect(await person.json()).not.toHaveProperty("language");
    expect((await patch(command({ language: "auto" }, cleared.version))).status).toBe(200);
    expect((await read()).language).toBe("auto");
  } finally {
    await account.remove();
  }
});
it("refuses administration to ordinary users and hides nothing but accounts from administrators", async () => {
  const bob = await token("bob");
  expect((await request("/api/v1/admin/users", bob)).status).toBe(403);
  expect((await request("/api/v1/admin/audit", bob)).status).toBe(403);
  await withGlobalRole(FIXTURES.eve, "admin", async () => {
    const response = await request("/api/v1/admin/users", await token("eve"));
    expect(response.status).toBe(200);
    const users = (await response.json()) as unknown[];
    // Accounts only: the strict schema would reject any project, membership or content field.
    for (const user of users) AdminUserSchema.parse(user);
  });
});
it("disables an account at once for API and realtime, and only a superuser touches administrators", async () => {
  const account = await scratchAccount();
  const socket = new WebSocket(apiURL.replace("http", "ws") + "/api/v1/events");
  const closed = new Promise<number>((resolve) => socket.on("close", (code) => resolve(code)));
  try {
    await new Promise<void>((resolve, reject) => {
      socket.on("open", () => socket.send(JSON.stringify({ token: account.token })));
      socket.on("message", (raw) => {
        if ((JSON.parse(raw.toString()) as { type: string }).type === "ready") resolve();
      });
      socket.on("error", reject);
    });
    await withGlobalRole(FIXTURES.eve, "admin", async () => {
      const eve = await token("eve");
      const disabled = await request(
        "/api/v1/admin/users/" + account.id,
        eve,
        "PATCH",
        command({ enabled: false }, await version(account.id)),
      );
      expect(disabled.status).toBe(200);
      expect((await request("/api/v1/me", account.token)).status).toBe(401);
      expect(await closed).toBe(1008);
      // An administrator cannot promote anybody nor touch another administrator.
      const promote = await request(
        "/api/v1/admin/users/" + account.id,
        eve,
        "PATCH",
        command({ globalRole: "admin" }, await version(account.id)),
      );
      expect(promote.status).toBe(403);
      await withGlobalRole(FIXTURES.alice, "admin", async () => {
        const other = await request(
          "/api/v1/admin/users/" + FIXTURES.alice,
          eve,
          "PATCH",
          command({ enabled: false }, await version(FIXTURES.alice)),
        );
        expect(other.status).toBe(403);
      });
      const enabled = await request(
        "/api/v1/admin/users/" + account.id,
        eve,
        "PATCH",
        command({ enabled: true }, await version(account.id)),
      );
      expect(enabled.status).toBe(200);
      expect((await request("/api/v1/me", account.token)).status).toBe(200);
    });
  } finally {
    socket.close();
    await account.remove();
  }
});
it("keeps the last enabled superuser and lets a superuser appoint administrators", async () => {
  const account = await scratchAccount();
  await request("/api/v1/me", account.token);
  try {
    await withGlobalRole(FIXTURES.alice, "superuser", async () => {
      const others = await pool.query(
        "SELECT count(*)::int AS n FROM users WHERE global_role='superuser' AND enabled AND id<>$1",
        [FIXTURES.alice],
      );
      expect(others.rows[0].n).toBe(0);
      const alice = await token("alice");
      const self = await request(
        "/api/v1/admin/users/" + FIXTURES.alice,
        alice,
        "PATCH",
        command({ globalRole: "user" }, await version(FIXTURES.alice)),
      );
      expect(self.status).toBe(409);
      const appoint = await request(
        "/api/v1/admin/users/" + account.id,
        alice,
        "PATCH",
        command({ globalRole: "admin" }, await version(account.id)),
      );
      expect(appoint.status).toBe(200);
      expect(ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json()).globalRole).toBe(
        "admin",
      );
    });
  } finally {
    await pool.query("UPDATE users SET global_role='user' WHERE id=$1", [account.id]);
    await account.remove();
  }
});
it("applies a demotion that commits while a superuser's change waits for its locks", async () => {
  const account = await scratchAccount();
  await request("/api/v1/me", account.token);
  try {
    await withGlobalRole(FIXTURES.alice, "superuser", () =>
      withGlobalRole(FIXTURES.eve, "superuser", async () => {
        const eve = await token("eve");
        const expected = await version(account.id);
        // Alice demotes Eve. Eve's request authenticated as a superuser and waits for the superusers'
        // locks; once the demotion commits it may not appoint an administrator any more.
        const promote = await commitWhileWaiting(
          async (c) => {
            await c.query(
              "SELECT id FROM users WHERE global_role='superuser' AND enabled ORDER BY id FOR UPDATE",
            );
            await c.query("UPDATE users SET global_role='admin' WHERE id=$1", [FIXTURES.eve]);
          },
          () =>
            request(
              "/api/v1/admin/users/" + account.id,
              eve,
              "PATCH",
              command({ globalRole: "admin" }, expected),
            ),
        );
        expect(promote.status).toBe(403);
        const after = await pool.query("SELECT global_role FROM users WHERE id=$1", [account.id]);
        expect(after.rows[0].global_role).toBe("user");
      }),
    );
  } finally {
    await account.remove();
  }
});
it("shows administrators a journal of IDs and actions without names or content", async () => {
  await withGlobalRole(FIXTURES.eve, "admin", async () => {
    const eve = await token("eve");
    const first = AuditPageSchema.parse(await (await request("/api/v1/admin/audit?limit=2", eve)).json());
    expect(first.entries.length).toBe(2);
    expect(first.next).not.toBeNull();
    const second = AuditPageSchema.parse(
      await (
        await request("/api/v1/admin/audit?limit=2&cursor=" + encodeURIComponent(first.next!), eve)
      ).json(),
    );
    expect(second.entries.map((e) => e.id)).not.toContain(first.entries[0]!.id);
    expect(second.entries[0]!.occurredAt <= first.entries[1]!.occurredAt).toBe(true);
    const names = (
      await pool.query<{ name: string }>("SELECT name FROM users UNION ALL SELECT name FROM projects")
    ).rows;
    const text = JSON.stringify(first) + JSON.stringify(second);
    for (const { name } of names) expect(text).not.toContain(name);
    expect((await request("/api/v1/admin/audit?cursor=bad", eve)).status).toBe(400);
  });
});
