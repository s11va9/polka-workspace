// Keycloak admin REST helpers for realm security tests in the disposable check stack.
import { randomBytes } from "node:crypto";
import { totp } from "./totp.js";
const base = () => process.env.KC_ADMIN_URL ?? "http://keycloak:8080";
// Password grant for tests only: this client exists only in the throwaway check realm
// (scripts/test/check_env.py); polka-web, the client of the stands, refuses the password grant.
export const TEST_CLIENT = "polka-check";
async function adminToken() {
  const response = await fetch(base() + "/realms/master/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: process.env.KC_BOOTSTRAP_ADMIN_USERNAME ?? "",
      password: process.env.KC_BOOTSTRAP_ADMIN_PASSWORD ?? "",
    }),
  });
  if (!response.ok) throw new Error("Keycloak admin login failed: " + response.status);
  return ((await response.json()) as { access_token: string }).access_token;
}
export async function admin(path: string, init: RequestInit = {}) {
  return fetch(base() + "/admin/realms/polka-dev" + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + (await adminToken()),
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}
type ScratchProfile = { email?: string; emailVerified?: boolean; firstName?: string; lastName?: string };
export async function createScratchUser(
  password = randomBytes(16).toString("hex"),
  profile: ScratchProfile = {},
) {
  const username = "scratch-" + randomBytes(4).toString("hex");
  const response = await admin("/users", {
    method: "POST",
    body: JSON.stringify({
      username,
      enabled: true,
      email: username + "@polka.test",
      emailVerified: true,
      credentials: [{ type: "password", value: password, temporary: false }],
      ...profile,
    }),
  });
  if (response.status !== 201) return { response, username, password, id: "" };
  return {
    response,
    username,
    password,
    id: (response.headers.get("location") ?? "").split("/").pop() ?? "",
  };
}
export async function grantRealmRole(userId: string, name: string) {
  const role = await (await admin("/roles/" + encodeURIComponent(name))).json();
  return admin(`/users/${userId}/role-mappings/realm`, { method: "POST", body: JSON.stringify([role]) });
}
export async function passwordLogin(username: string, password: string, client = TEST_CLIENT) {
  const response = await fetch(base() + "/realms/polka-dev/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "password", client_id: client, username, password }),
  });
  return {
    status: response.status,
    body: (await response.json()) as { error?: string; error_description?: string },
  };
}
// A full OIDC session of a fixture user: access token, refresh token and session id (sid).
export async function passwordSession(username: string) {
  const response = await fetch(base() + "/realms/polka-dev/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: TEST_CLIENT,
      username,
      password: process.env.POLKA_DEMO_PASSWORD ?? "",
      totp: totp(),
    }),
  });
  if (!response.ok) throw new Error("Fixture login failed: " + response.status);
  const data = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    session_state: string;
  };
  return { access: data.access_token, refresh: data.refresh_token, sid: data.session_state };
}
export async function logout(refreshToken: string) {
  return fetch(base() + "/realms/polka-dev/protocol/openid-connect/logout", {
    method: "POST",
    body: new URLSearchParams({ client_id: TEST_CLIENT, refresh_token: refreshToken }),
  });
}
// A brand-new Keycloak account signed in through the test client, as an employee created by an
// administrator: no row in the application yet (it appears at first sign-in), no second factor.
export async function scratchAccount(profile: ScratchProfile = {}) {
  const user = await createScratchUser(undefined, { firstName: "Новый", lastName: "Сотрудник", ...profile });
  if (user.response.status !== 201) throw new Error("Scratch account failed: " + user.response.status);
  await admin(`/users/${user.id}`, { method: "PUT", body: JSON.stringify({ requiredActions: [] }) });
  let lastIssuedAt = 0;
  const login = async () => {
    // Tests that change identity claims need a strictly newer signed snapshot. Keycloak iat has
    // one-second resolution, so two logins in the same second are not an ordered change.
    if (lastIssuedAt)
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, (lastIssuedAt + 1) * 1000 - Date.now() + 25)),
      );
    const response = await fetch(base() + "/realms/polka-dev/protocol/openid-connect/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "password",
        client_id: TEST_CLIENT,
        username: user.username,
        password: user.password,
      }),
    });
    if (!response.ok) throw new Error("Scratch login failed: " + response.status);
    const token = ((await response.json()) as { access_token: string }).access_token;
    lastIssuedAt = (JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()) as { iat: number })
      .iat;
    return token;
  };
  return {
    id: user.id,
    username: user.username,
    email: profile.email ?? user.username + "@polka.test",
    token: await login(),
    login,
    remove: () => admin(`/users/${user.id}`, { method: "DELETE" }),
  };
}
