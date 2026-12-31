import { useSyncExternalStore } from "react";

export type Language = "en" | "ru" | "zh-CN";
export type Messages = Readonly<Record<string, string>>;

// Match the first supported language, including regional and script variants.
// Unknown languages use the same English default as the public documentation.
export function detectLanguage(preferences: readonly string[]): Language {
  for (const tag of preferences) {
    const base = tag.trim().toLowerCase().split(/[-_]/, 1)[0];
    if (base === "ru" || base === "en") return base;
    if (base === "zh") return "zh-CN";
  }
  return "en";
}

// This store belongs to one browser tab. Modules can keep translated labels in
// getters and reuse formatters without remounting editors when the locale changes.
let active: Language = "ru";
let catalog: Messages = {};
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}
export function currentLanguage(): Language {
  return active;
}
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, currentLanguage, currentLanguage);
}
export function setLanguage(language: Language, messages: Messages) {
  const changed = language !== active;
  active = language;
  catalog = messages;
  if (typeof document !== "undefined") document.documentElement.lang = language;
  if (changed) for (const notify of listeners) notify();
}

// Only application-owned messages enter the catalogue. Arguments, including
// names and user-authored text, are inserted once and never translated as keys.
export function tr(source: string, ...args: unknown[]): string {
  const pattern = active !== "ru" && Object.hasOwn(catalog, source) ? catalog[source]! : source;
  return args.length ? pattern.replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)])) : pattern;
}

export function translatedError(message: string, fallback: string) {
  if (active === "ru") return message;
  return Object.hasOwn(catalog, message) ? catalog[message]! : fallback;
}

// Calendar days are stored as ISO dates, independent of the device time zone.
export function formatDay(iso: string | null) {
  if (!iso || active === "zh-CN" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso ?? "";
  const [year, month, day] = iso.split("-");
  return active === "en" ? [month, day, year].join("/") : [day, month, year].join(".");
}

export function localDateFormat(options: Intl.DateTimeFormatOptions) {
  let language: Language | undefined;
  let formatter: Intl.DateTimeFormat;
  return {
    format(value: Date | number) {
      if (language !== active) {
        language = active;
        formatter = new Intl.DateTimeFormat(language, options);
      }
      return formatter.format(value);
    },
  };
}

const rules = new Map<Language, Intl.PluralRules>();
export const localPlurals = {
  select(value: number) {
    const formatter = rules.get(active) ?? new Intl.PluralRules(active);
    rules.set(active, formatter);
    return formatter.select(value);
  },
};
