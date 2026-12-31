import { it, expect } from "vitest";
import { decodeJwt } from "jose";
import {
  admin,
  createScratchUser,
  passwordLogin,
  passwordSession,
  logout,
  TEST_CLIENT,
} from "../../keycloak-admin.js";
import { apiURL } from "../../helpers.js";
// F-005 (M-1): the realm itself limits password guessing and weak passwords; passkeys stay off.
it("refuses the password grant to polka-web, so every sign-in goes through the browser flow", async () => {
  const refused = await passwordLogin("alice", process.env.POLKA_DEMO_PASSWORD ?? "", "polka-web");
  expect(refused.body.error).toBe("unauthorized_client");
});
it("renews short access tokens within a twelve-hour session without extending its absolute end", async () => {
  const realm = (await (await admin("")).json()) as Record<string, unknown>;
  expect(realm).toMatchObject({
    ssoSessionIdleTimeout: 43200,
    ssoSessionMaxLifespan: 43200,
    clientSessionIdleTimeout: 43200,
    clientSessionMaxLifespan: 43200,
  });
  const session = await passwordSession("alice");
  let refresh = session.refresh;
  try {
    const first = decodeJwt(refresh);
    expect(first.exp! - first.iat!).toBeGreaterThanOrEqual(43195);
    expect(first.exp! - first.iat!).toBeLessThanOrEqual(43200);
    const access = decodeJwt(session.access);
    expect(access.exp! - access.iat!).toBeLessThanOrEqual(600);
    // A later refresh must keep the original session deadline, rather than start another 12 hours.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const response = await fetch(
      (process.env.KC_ADMIN_URL ?? "http://keycloak:8080") +
        "/realms/polka-dev/protocol/openid-connect/token",
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: TEST_CLIENT,
          refresh_token: refresh,
        }),
      },
    );
    expect(response.status).toBe(200);
    const renewed = (await response.json()) as {
      access_token: string;
      refresh_token: string;
      session_state: string;
      expires_in: number;
    };
    refresh = renewed.refresh_token;
    expect(renewed.session_state).toBe(session.sid);
    expect(decodeJwt(refresh).exp).toBe(first.exp);
    expect(renewed.expires_in).toBeGreaterThan(0);
    expect(renewed.expires_in).toBeLessThanOrEqual(600);
    expect(
      (
        await fetch(apiURL + "/api/v1/me", {
          headers: { Authorization: "Bearer " + renewed.access_token },
        })
      ).status,
    ).toBe(200);
  } finally {
    await logout(refresh);
  }
});
it("temporarily locks an account after repeated wrong passwords without revealing the lock", async () => {
  const user = await createScratchUser();
  try {
    expect(user.response.status).toBe(201);
    const wrong = await passwordLogin(user.username, "wrong-" + user.password);
    expect(wrong.body.error).toBe("invalid_grant");
    for (let attempt = 0; attempt < 5; attempt++)
      await passwordLogin(user.username, "wrong-" + user.password);
    // The correct password now fails exactly like a wrong one: same status and same message.
    const locked = await passwordLogin(user.username, user.password);
    expect(locked).toEqual(wrong);
    const status = (await (await admin(`/attack-detection/brute-force/users/${user.id}`)).json()) as {
      disabled: boolean;
    };
    expect(status.disabled).toBe(true);
  } finally {
    if (user.id) await admin(`/users/${user.id}`, { method: "DELETE" });
  }
});
it("rejects a password shorter than the policy and one equal to the username", async () => {
  const short = await createScratchUser("Short-pass1");
  if (short.id) await admin(`/users/${short.id}`, { method: "DELETE" });
  expect(short.response.status).toBe(400);
  const same = await createScratchUser();
  try {
    const reset = await admin(`/users/${same.id}/reset-password`, {
      method: "PUT",
      body: JSON.stringify({ type: "password", value: same.username + "-but-long", temporary: false }),
    });
    expect(reset.status).toBe(204);
    const equal = await admin(`/users/${same.id}/reset-password`, {
      method: "PUT",
      body: JSON.stringify({ type: "password", value: same.username, temporary: false }),
    });
    expect(equal.status).toBe(400);
  } finally {
    if (same.id) await admin(`/users/${same.id}`, { method: "DELETE" });
  }
});
// Code reuse is allowed only in the check realm (scripts/test/check_env.py); mfa.spec.ts checks it off.
it("uses the agreed TOTP policy and keeps passkey registration disabled", async () => {
  const realm = (await (await admin("")).json()) as Record<string, unknown>;
  expect(realm).toMatchObject({
    otpPolicyType: "totp",
    otpPolicyAlgorithm: "HmacSHA1",
    otpPolicyDigits: 6,
    otpPolicyPeriod: 30,
    otpPolicyLookAheadWindow: 1,
    bruteForceProtected: true,
  });
  for (const alias of ["webauthn-register", "webauthn-register-passwordless"]) {
    const action = (await (await admin(`/authentication/required-actions/${alias}`)).json()) as {
      enabled: boolean;
    };
    expect(action.enabled).toBe(false);
  }
});
