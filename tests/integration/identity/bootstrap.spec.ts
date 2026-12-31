import { it, expect, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { pool } from "@polka/db";
import { ProfileSchema } from "@polka/contracts";
import { request } from "../../helpers.js";
import { admin, scratchAccount } from "../../keycloak-admin.js";
afterAll(() => pool.end());
// F-005: the first superuser comes from a one-time install command; the password stays in Keycloak.
const bootstrap = (email: string) =>
  spawnSync(
    "pnpm",
    ["exec", "tsx", "scripts/admin/bootstrap-superuser.ts", "--email", email, "--name", "Первый Админ"],
    {
      encoding: "utf8",
    },
  );
async function reset(...ids: string[]) {
  await pool.query("UPDATE users SET global_role='user' WHERE id=ANY($1::uuid[])", [ids]);
  await pool.query("DELETE FROM bootstrap_grants");
}
it("grants the first superuser at the first verified sign-in and refuses to run twice", async () => {
  expect((await pool.query("SELECT 1 FROM users WHERE global_role='superuser'")).rowCount).toBe(0);
  const email = `boss-${randomBytes(4).toString("hex")}@polka.test`;
  const first = bootstrap(email);
  expect(first.status, first.stderr).toBe(0);
  expect(first.stdout).toContain("при первом входе");
  const again = bootstrap("other-" + email);
  expect(again.status).toBe(1);
  expect(again.stderr).toContain("Суперпользователь уже есть");
  const account = await scratchAccount({ email });
  try {
    const me = ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json());
    expect(me.globalRole).toBe("superuser");
    const journal = await pool.query(
      "SELECT actor_type,action,reason FROM audit_log WHERE object_id=$1 ORDER BY occurred_at,action",
      [account.id],
    );
    expect(journal.rows).toEqual([
      { actor_type: "user", action: "user.provisioned", reason: null },
      {
        actor_type: "system",
        action: "user.role_granted",
        reason: "Команда установки: первый суперпользователь",
      },
    ]);
  } finally {
    await reset(account.id);
    await account.remove();
  }
});
it("promotes an account that has already signed in with that verified email", async () => {
  const account = await scratchAccount();
  try {
    await request("/api/v1/me", account.token);
    const result = bootstrap(account.email);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("назначен");
    const me = ProfileSchema.parse(await (await request("/api/v1/me", account.token)).json());
    expect(me.globalRole).toBe("superuser");
  } finally {
    await reset(account.id);
    await account.remove();
  }
});
it("grants the pending role once an existing account's address is verified, and only once", async () => {
  const account = await scratchAccount({ emailVerified: false });
  try {
    const me = async (jwt: string) =>
      ProfileSchema.parse(await (await request("/api/v1/me", jwt)).json()).globalRole;
    // The first sign-in happened before the address was confirmed.
    expect(await me(account.token)).toBe("user");
    const result = bootstrap(account.email);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("при первом входе");
    await admin(`/users/${account.id}`, { method: "PUT", body: JSON.stringify({ emailVerified: true }) });
    const verified = await account.login();
    expect(await me(verified)).toBe("superuser");
    expect(await me(verified)).toBe("superuser");
    expect((await pool.query("SELECT 1 FROM bootstrap_grants")).rowCount).toBe(0);
    const granted = await pool.query(
      "SELECT actor_type FROM audit_log WHERE object_id=$1 AND action='user.role_granted'",
      [account.id],
    );
    expect(granted.rows).toEqual([{ actor_type: "system" }]);
  } finally {
    await reset(account.id);
    await account.remove();
  }
});
