import { it, expect } from "vitest";
import { waitForMail } from "../mail.js";
import { admin, createScratchUser } from "../keycloak-admin.js";
// Proves the check stack's mail path: Keycloak → SMTP → mail trap → test API.
it("delivers Keycloak mail to the local mail trap", async () => {
  const base = process.env.KC_ADMIN_URL ?? "http://keycloak:8080";
  const login = await fetch(base + "/realms/master/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: process.env.KC_BOOTSTRAP_ADMIN_USERNAME ?? "",
      password: process.env.KC_BOOTSTRAP_ADMIN_PASSWORD ?? "",
    }),
  });
  expect(login.status).toBe(200);
  const headers = {
    Authorization: "Bearer " + ((await login.json()) as { access_token: string }).access_token,
  };
  const users = (await (
    await fetch(base + "/admin/realms/polka-dev/users?exact=true&username=bob", { headers })
  ).json()) as { id: string }[];
  const sent = await fetch(
    base + `/admin/realms/polka-dev/users/${users[0]!.id}/execute-actions-email?lifespan=300`,
    {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(["VERIFY_EMAIL"]),
    },
  );
  expect(sent.status).toBe(204);
  const mail = await waitForMail("bob@polka.test");
  expect(mail.text).toContain("/realms/polka-dev/login-actions/action-token");
});

it.each([
  [
    "en",
    "Polka",
    "Update your Polka account",
    "Verify your email address",
    "Verify your Polka email address",
    "5 minutes",
  ],
  [
    "ru",
    "Полка",
    "Обновите учётную запись в Полке",
    "Подтвердить адрес почты",
    "Подтвердите адрес почты для Полки",
    "5 мин.",
  ],
  ["zh-CN", "波尔卡", "更新波尔卡账号", "验证邮箱", "验证波尔卡邮箱", "5 分钟"],
] as const)(
  "renders %s account actions and email verification in both MIME parts",
  async (locale, brand, subject, verify, verifySubject, expiry) => {
    const account = await createScratchUser(undefined, { emailVerified: false });
    expect(account.response.status).toBe(201);
    const path = "/users/" + account.id;
    const address = account.username + "@polka.test";
    try {
      const configured = await admin(path, {
        method: "PUT",
        body: JSON.stringify({
          email: address,
          emailVerified: false,
          firstName: "Pilot",
          lastName: "Check",
          attributes: { locale: [locale] },
        }),
      });
      expect(configured.status).toBe(204);
      for (const [operation, title, body] of [
        ["execute-actions-email", subject, JSON.stringify(["VERIFY_EMAIL", "UPDATE_PASSWORD"])],
        ["send-verify-email", verifySubject, undefined],
      ] as const) {
        const sent = await admin(path + "/" + operation + "?lifespan=300", {
          method: "PUT",
          ...(body ? { body } : {}),
        });
        expect(sent.status, operation).toBe(204);
        const mail = await waitForMail(address, body ? undefined : new RegExp("^" + verifySubject + "$"));
        expect(mail.subject).toBe(title);
        expect(mail.html.includes(brand)).toBe(true);
        // Avoid assertion output containing action tokens.
        for (const part of [mail.html, mail.text]) {
          expect(part.includes("/realms/polka-dev/login-actions/action-token")).toBe(true);
          expect(part.includes(expiry)).toBe(true);
          expect(part.includes("requiredAction.") || /\{\d+\}/.test(part)).toBe(false);
          if (body) expect(part.includes(verify)).toBe(true);
        }
      }
    } finally {
      await admin(path, { method: "DELETE" });
    }
  },
  45000,
);
