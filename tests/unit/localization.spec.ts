import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, expect, it } from "vitest";
import {
  detectLanguage,
  formatDay,
  localDateFormat,
  setLanguage,
  tr,
  translatedError,
  type Messages,
} from "../../packages/ui/src/locale.js";
import en from "../../apps/web/src/i18n/en.js";
import zh from "../../apps/web/src/i18n/zh-CN.js";
import { loginMessages } from "../../apps/web/src/i18n/login.js";
import { UpdateProfileSchema, CreateProjectSchema, TemplateReferenceSchema } from "@polka/contracts";

afterEach(() => setLanguage("ru", {}));

it("uses the first supported browser language and falls back to English", () => {
  expect(detectLanguage(["fr-FR", "ru-KZ", "en-GB"])).toBe("ru");
  expect(detectLanguage(["en-AU", "zh-Hans"])).toBe("en");
  for (const tag of ["zh", "zh-CN", "zh_TW", "ZH-hans-CN", "zh-Hant-HK"]) {
    expect(detectLanguage([tag])).toBe("zh-CN");
  }
  expect(detectLanguage(["russian", "zho", "de-DE"])).toBe("en");
  expect(detectLanguage([])).toBe("en");
});

it("only accepts supported account preferences and resolved initial languages", () => {
  const cmd = { commandId: "10000000-0000-4000-8000-000000000001", expectedVersion: 1 };
  for (const language of ["auto", "en", "ru", "zh-CN"]) {
    expect(UpdateProfileSchema.safeParse({ ...cmd, payload: { language } }).success).toBe(true);
  }
  for (const payload of [
    {},
    { language: "de" },
    { language: "zh_CN" },
    { language: "ru", id: cmd.commandId },
  ]) {
    expect(UpdateProfileSchema.safeParse({ ...cmd, payload }).success).toBe(false);
  }
  expect(
    CreateProjectSchema.safeParse({
      commandId: cmd.commandId,
      payload: { name: "Test", initialLanguage: "auto" },
    }).success,
  ).toBe(false);
  expect(
    TemplateReferenceSchema.safeParse({ kind: "saved", id: cmd.commandId, initialLanguage: "en" }).success,
  ).toBe(false);
});

it("keeps dynamic text intact and formats calendar days without time-zone shifts", () => {
  const date = "2028-02-29";
  const label = localDateFormat({ month: "long", timeZone: "UTC" });
  const instant = new Date(date + "T00:00:00Z");
  const name = "Задача {1} $&";
  setLanguage("en", en);
  expect(tr("Открыть задачу: {0}", name)).toBe("Open task: " + name);
  expect(tr("constructor")).toBe("constructor");
  expect(translatedError("Доска не найдена", "fallback")).toBe("Board not found.");
  expect(translatedError("private details", "fallback")).toBe("fallback");
  expect(formatDay(date)).toBe("02/29/2028");
  expect(label.format(instant)).toBe("February");
  setLanguage("zh-CN", zh);
  expect(formatDay(date)).toBe(date);
  expect(label.format(instant)).toBe(
    new Intl.DateTimeFormat("zh-CN", { month: "long", timeZone: "UTC" }).format(instant),
  );
  setLanguage("ru", {});
  expect(formatDay(date)).toBe("29.02.2028");
  expect(formatDay(null)).toBe("");
  expect(tr("Открыть задачу: {0}", name)).toBe("Открыть задачу: " + name);
});

it("covers every literal UI message and preserves its parameters, including the small sign-in bundle", () => {
  const catalogs: Messages[] = [en, zh];
  const keys = Object.keys(en).sort();
  expect(Object.keys(zh).sort()).toEqual(keys);
  const params = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();
  const invalid = new Set<string>();
  for (const table of catalogs) {
    for (const key of keys) {
      const value = table[key]!;
      if (!value.trim() || /[А-ЯЁа-яё]/.test(value) || params(value) !== params(key)) invalid.add(key);
    }
  }
  for (const dir of ["apps/web/src", "packages/ui/src", "packages/editor/src"]) {
    for (const file of readdirSync(dir, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file) || file.startsWith("i18n/")) continue;
      const path = join(dir, file);
      const src = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
      const login = /(?:login-demo|keycloak-login)\.tsx$/.test(path);
      function visit(n: ts.Node) {
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "tr") {
          const key = n.arguments[0];
          if (key && ts.isStringLiteralLike(key)) {
            const count = n.arguments.length - 1;
            const used = [...key.text.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
            if (used.some((i) => i >= count) || new Set(used).size !== count)
              invalid.add(path + ": " + key.text);
            for (const table of catalogs)
              if (!Object.hasOwn(table, key.text)) invalid.add(path + ": " + key.text);
            if (login)
              for (const [locale, table] of [
                ["en", en],
                ["zh-CN", zh],
              ] as const) {
                if ((loginMessages[locale] as Messages)[key.text] !== (table as Messages)[key.text])
                  invalid.add(path + ": " + key.text);
              }
          }
        }
        if (ts.isJsxText(n) && /\p{Script=Cyrillic}/u.test(n.text)) invalid.add(path + ": " + n.text.trim());
        ts.forEachChild(n, visit);
      }
      visit(src);
    }
  }
  expect([...invalid]).toEqual([]);
});

it("enables the same locales and message keys in the identity provider", () => {
  const realm = JSON.parse(readFileSync("infra/keycloak/realm.template.json", "utf8"));
  expect(realm.internationalizationEnabled).toBe(true);
  expect(realm.defaultLocale).toBe("en");
  expect(realm.emailTheme).toBe("polka");
  expect(realm.supportedLocales.sort()).toEqual(["en", "ru", "zh-CN"]);
  const keys = (language: string) =>
    readFileSync("infra/keycloak/themes/polka/login/messages/messages_" + language + ".properties", "utf8")
      .split("\n")
      .filter((l) => l.trim() && !l.startsWith("#"))
      .map((l) => l.split("=")[0])
      .sort();
  expect(keys("ru")).toEqual(keys("en"));
  expect(keys("zh_CN")).toEqual(keys("en"));
  const loginKeys = keys("en");
  expect(new Set(loginKeys).size).toBe(loginKeys.length);
  expect(loginKeys).toEqual(
    expect.arrayContaining([
      "languages",
      "locale_zh-CN",
      "polkaRecoveryFilename",
      "polkaAuthenticatorQr",
      "polkaWarning",
      "recovery-code-config-header",
      "recovery-codes-download-file-date",
    ]),
  );
  const emailKeys = (language: string) => {
    const source = readFileSync(
      "infra/keycloak/themes/polka/email/messages/messages_" + language + ".properties",
      "utf8",
    );
    if (language !== "ru") expect(source).not.toMatch(/\p{Script=Cyrillic}/u);
    const lines = source.split("\n").filter((line) => line && !line.startsWith("#"));
    const names = lines.map((line) => line.split("=")[0]);
    expect(new Set(names).size).toBe(lines.length);
    expect(names).toContain("passwordResetBodyHtml");
    return lines.map((line) => [line.split("=")[0], (line.match(/\{\d+\}/g) ?? []).sort()]).sort();
  };
  expect(emailKeys("ru")).toEqual(emailKeys("en"));
  expect(emailKeys("zh_CN")).toEqual(emailKeys("en"));
});
