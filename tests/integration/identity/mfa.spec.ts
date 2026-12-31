import { it, expect } from "vitest";
import { admin, TEST_CLIENT } from "../../keycloak-admin.js";
import { totp } from "../../totp.js";
// Failures less than a second apart count as guessing and lock the account for a minute.
const pause = () => new Promise((resolve) => setTimeout(resolve, 1200));
// F-005: a password login always needs a second factor, and a used TOTP code is refused again.
const tokenURL =
  (process.env.KC_ADMIN_URL ?? "http://keycloak:8080") + "/realms/polka-dev/protocol/openid-connect/token";
async function login(username: string, code?: string) {
  const response = await fetch(tokenURL, {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: TEST_CLIENT,
      username,
      password: process.env.POLKA_DEMO_PASSWORD ?? "",
      ...(code === undefined ? {} : { totp: code }),
    }),
  });
  return { status: response.status, body: (await response.json()) as { error?: string } };
}
it("refuses a correct password without the TOTP code or with a wrong one", async () => {
  expect((await login("eve")).body.error).toBe("invalid_grant");
  await pause();
  const wrong = String((Number(totp()) + 500_000) % 1_000_000).padStart(6, "0");
  expect((await login("eve", wrong)).body.error).toBe("invalid_grant");
  await pause();
  expect((await login("eve", totp())).status).toBe(200);
});
// Keycloak replaces the OTP policy as a whole and ignores a lone otpPolicyCodeReusable field.
async function setCodeReuse(reusable: boolean) {
  const realm = (await (await admin("")).json()) as Record<string, unknown>;
  const policy = Object.fromEntries(Object.entries(realm).filter(([key]) => key.startsWith("otpPolicy")));
  await admin("", { method: "PUT", body: JSON.stringify({ ...policy, otpPolicyCodeReusable: reusable }) });
  const applied = (await (await admin("")).json()) as { otpPolicyCodeReusable: boolean };
  expect(applied.otpPolicyCodeReusable).toBe(reusable);
}
it("refuses a TOTP code the second time when reuse is off, as in production", async () => {
  await setCodeReuse(false);
  try {
    const code = totp();
    expect((await login("eve", code)).status).toBe(200);
    expect((await login("eve", code)).body.error).toBe("invalid_grant");
  } finally {
    await setCodeReuse(true);
  }
});
it("requires TOTP and recovery codes from every account except shared demo ones; passkeys stay off", async () => {
  const actions = (await (await admin("/authentication/required-actions")).json()) as {
    alias: string;
    enabled: boolean;
    defaultAction: boolean;
  }[];
  const byAlias = Object.fromEntries(actions.map((a) => [a.alias, a]));
  expect(byAlias.UPDATE_PASSWORD).toMatchObject({ enabled: true, defaultAction: false });
  expect(byAlias.CONFIGURE_TOTP).toMatchObject({ enabled: true, defaultAction: true });
  expect(byAlias.CONFIGURE_RECOVERY_AUTHN_CODES).toMatchObject({ enabled: true, defaultAction: true });
  const realm = (await (await admin("")).json()) as { browserFlow: string };
  const steps = (await (
    await admin(`/authentication/flows/${encodeURIComponent(realm.browserFlow)}/executions`)
  ).json()) as {
    displayName: string;
    providerId?: string;
    requirement: string;
    level: number;
    authenticationConfig?: string;
  }[];
  const at = (name: string) => steps.findIndex((s) => s.displayName === name);
  // Users who have TOTP or recovery codes must use one of them...
  expect(steps[at("polka second factor")]?.requirement).toBe("CONDITIONAL");
  expect(steps.slice(at("polka second factor") + 1, at("polka second factor setup"))).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ displayName: "OTP Form", requirement: "ALTERNATIVE" }),
      expect.objectContaining({
        displayName: "Recovery Authentication Code Form",
        requirement: "ALTERNATIVE",
      }),
    ]),
  );
  // ...and users with neither must set up TOTP before the login completes.
  expect(steps.slice(at("polka second factor setup") + 1)).toEqual(
    expect.arrayContaining([expect.objectContaining({ displayName: "OTP Form", requirement: "REQUIRED" })]),
  );
  // Shared demo accounts of the dev stand (role polka-demo) are neither asked for a code nor made
  // to set one up: both sub-flows carry the negated role condition.
  const demo = steps.flatMap((s, i) => (s.providerId === "conditional-user-role" ? [i] : []));
  expect(demo).toHaveLength(2);
  expect(demo[0]).toBeGreaterThan(at("polka second factor"));
  expect(demo[0]).toBeLessThan(at("polka second factor setup"));
  expect(demo[1]).toBeGreaterThan(at("polka second factor setup"));
  for (const i of demo) {
    expect(steps[i]?.requirement).toBe("REQUIRED");
    const config = (await (
      await admin(`/authentication/config/${steps[i]?.authenticationConfig}`)
    ).json()) as {
      config: Record<string, string>;
    };
    expect(config.config).toEqual({ condUserRole: "polka-demo", negate: "true" });
  }
});
