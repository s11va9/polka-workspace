import { afterAll, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { pool } from "@polka/db";
import { ProfileSchema } from "@polka/contracts";
import { decodeJwt } from "jose";
import { request } from "../helpers.js";
import { admin, scratchAccount } from "../keycloak-admin.js";
import { commitWhileWaiting } from "../integration/identity/locks.js";

afterAll(() => pool.end());
const state = async (id: string) =>
  (
    await pool.query<{ email: string; email_verified: boolean; global_role: string }>(
      "SELECT email,email_verified,global_role FROM users WHERE id=$1",
      [id],
    )
  ).rows[0]!;
const bootstrap = (email: string) =>
  spawnSync(
    "pnpm",
    ["exec", "tsx", "scripts/admin/bootstrap-superuser.ts", "--email", email, "--name", "Первый Админ"],
    { encoding: "utf8" },
  );
async function reset(id: string) {
  await pool.query("UPDATE users SET enabled=true,global_role='user' WHERE id=$1", [id]);
  await pool.query("DELETE FROM bootstrap_grants");
}

it("a replaced unverified address cannot bootstrap the old email and an older valid token cannot restore it", async () => {
  const account = await scratchAccount();
  const replacement = "new-" + account.email;
  try {
    expect((await request("/api/v1/me", account.token)).status).toBe(200);
    await admin(`/users/${account.id}`, {
      method: "PUT",
      body: JSON.stringify({ email: replacement, emailVerified: false }),
    });
    const newer = await account.login();
    expect(ProfileSchema.parse(await (await request("/api/v1/me", newer)).json()).email).toBe(replacement);
    expect(await state(account.id)).toMatchObject({
      email: replacement,
      email_verified: false,
      global_role: "user",
    });
    expect((await request("/api/v1/me", account.token)).status).toBe(200);
    expect(await state(account.id)).toMatchObject({ email: replacement, email_verified: false });
    const grant = bootstrap(account.email);
    expect(grant.status, grant.stderr).toBe(0);
    expect(grant.stdout).toContain("при первом входе");
    expect((await request("/api/v1/me", account.token)).status).toBe(200);
    expect((await state(account.id)).global_role).toBe("user");
    expect(
      (await pool.query("SELECT 1 FROM bootstrap_grants WHERE email=$1", [account.email])).rowCount,
    ).toBe(1);
  } finally {
    await reset(account.id);
    await account.remove();
  }
});

it("removing verification clears the current email grant eligibility without an address change", async () => {
  const account = await scratchAccount();
  try {
    await request("/api/v1/me", account.token);
    await admin(`/users/${account.id}`, { method: "PUT", body: JSON.stringify({ emailVerified: false }) });
    const newer = await account.login();
    expect((await request("/api/v1/me", newer)).status).toBe(200);
    expect(await state(account.id)).toMatchObject({ email: account.email, email_verified: false });
    await request("/api/v1/me", account.token);
    expect((await state(account.id)).email_verified).toBe(false);
    const grant = bootstrap(account.email);
    expect(grant.status, grant.stderr).toBe(0);
    expect(grant.stdout).toContain("при первом входе");
    expect((await state(account.id)).global_role).toBe("user");
  } finally {
    await reset(account.id);
    await account.remove();
  }
});

it("a read refuses an account disabled while its email synchronization waits for the account lock", async () => {
  const account = await scratchAccount({ emailVerified: false });
  try {
    await request("/api/v1/me", account.token);
    await admin(`/users/${account.id}`, { method: "PUT", body: JSON.stringify({ emailVerified: true }) });
    const newer = await account.login();
    const response = await commitWhileWaiting(
      (c) => c.query("UPDATE users SET enabled=false WHERE id=$1", [account.id]),
      () => request("/api/v1/me", newer),
    );
    expect(response.status).toBe(401);
    expect((await state(account.id)).global_role).toBe("user");
  } finally {
    await reset(account.id);
    await account.remove();
  }
});

it("a read refuses a session revoked while its email synchronization waits for the account lock", async () => {
  const account = await scratchAccount({ emailVerified: false });
  let sid: string | undefined;
  try {
    await request("/api/v1/me", account.token);
    await admin(`/users/${account.id}`, { method: "PUT", body: JSON.stringify({ emailVerified: true }) });
    const newer = await account.login();
    sid = decodeJwt(newer).sid as string;
    expect(typeof sid).toBe("string");
    const response = await commitWhileWaiting(
      async (c) => {
        await c.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [account.id]);
        await c.query("INSERT INTO revoked_sessions(sid,expires_at) VALUES($1,now()+interval '1 hour')", [
          sid,
        ]);
      },
      () => request("/api/v1/me", newer),
    );
    expect(response.status).toBe(401);
    expect((await state(account.id)).global_role).toBe("user");
  } finally {
    if (sid) await pool.query("DELETE FROM revoked_sessions WHERE sid=$1", [sid]);
    await reset(account.id);
    await account.remove();
  }
});

it("conflicting verified addresses with the same iat revoke grant eligibility until a later snapshot", async () => {
  const account = await scratchAccount();
  const replacement = "same-second-" + account.email;
  try {
    await request("/api/v1/me", account.token);
    await admin(`/users/${account.id}`, {
      method: "PUT",
      body: JSON.stringify({ email: replacement, emailVerified: true }),
    });
    const changed = await account.login();
    // Keycloak signs the replacement claim. Set the stored snapshot timestamp to its second
    // deterministically: it models an earlier verified address with indistinguishable iat.
    await pool.query("UPDATE users SET email_claims_iat=$2 WHERE id=$1", [
      account.id,
      decodeJwt(changed).iat,
    ]);
    expect((await request("/api/v1/me", changed)).status).toBe(200);
    expect(await state(account.id)).toMatchObject({
      email: account.email,
      email_verified: false,
      global_role: "user",
    });
    const grant = bootstrap(account.email);
    expect(grant.status, grant.stderr).toBe(0);
    expect(grant.stdout).toContain("при первом входе");
    await request("/api/v1/me", changed);
    await request("/api/v1/me", account.token);
    expect(await state(account.id)).toMatchObject({ email_verified: false, global_role: "user" });
    const later = await account.login();
    expect((await request("/api/v1/me", later)).status).toBe(200);
    expect(await state(account.id)).toMatchObject({
      email: replacement,
      email_verified: true,
      global_role: "user",
    });
    expect(
      (await pool.query("SELECT 1 FROM bootstrap_grants WHERE email=$1", [account.email])).rowCount,
    ).toBe(1);
  } finally {
    await reset(account.id);
    await account.remove();
  }
});
