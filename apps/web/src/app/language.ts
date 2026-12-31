import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { LanguagePreference } from "@polka/contracts";
import type { PolkaClient } from "@polka/api-client";
import { detectLanguage, setLanguage, tr, useLanguage, type Language, type Messages } from "@polka/ui/locale";

export function browserLanguage(): Language {
  return detectLanguage(navigator.languages?.length ? navigator.languages : [navigator.language || "en"]);
}

const preferenceKey = (subject: string) => "polka.language." + subject;
export function savedPreference(subject: string): LanguagePreference {
  try {
    const value = localStorage.getItem(preferenceKey(subject));
    if (value === "en" || value === "ru" || value === "zh-CN") return value;
  } catch {
    // The profile is authoritative even when storage is disabled.
  }
  return "auto";
}

export async function fetchMessages(language: Language): Promise<Messages> {
  if (language === "en") return (await import("../i18n/en.js")).default;
  if (language === "zh-CN") return (await import("../i18n/zh-CN.js")).default;
  return {};
}

let request = 0;
export async function applyLanguage(preference: LanguagePreference) {
  const ticket = ++request;
  const language = preference === "auto" ? browserLanguage() : preference;
  const messages = await fetchMessages(language);
  if (ticket !== request) return;
  setLanguage(language, messages);
  document.title = tr("Полка — пространство для работы");
}

export function useProfileLanguage(
  subject: string,
  preference: LanguagePreference | undefined,
  client: PolkaClient,
) {
  const cache = useQueryClient();
  const active = useLanguage();
  useEffect(() => {
    if (preference !== "auto" || active !== browserLanguage()) return;
    const sync = () => {
      void client.rememberBrowserLanguage({ language: active }).catch(() => {
        // Keep the app usable offline. Retry on reconnect or the next session.
      });
    };
    sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [active, client, preference, subject]);
  useEffect(() => {
    const key = preferenceKey(subject);
    if (preference) {
      try {
        if (preference === "auto") localStorage.removeItem(key);
        else localStorage.setItem(key, preference);
      } catch {
        // Cross-tab caching is optional. Saving uses the account API.
      }
    }
    const change = () => {
      void applyLanguage(preference ?? savedPreference(subject)).catch(() => {
        // Keep the current UI usable during a temporary chunk download failure.
      });
    };
    const refresh = (event: StorageEvent) => {
      if (event.key === key || event.key === null) void cache.invalidateQueries({ queryKey: ["profile"] });
    };
    change();
    window.addEventListener("languagechange", change);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("languagechange", change);
      window.removeEventListener("storage", refresh);
    };
  }, [cache, preference, subject]);
}
