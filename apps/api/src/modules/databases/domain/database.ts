import { DomainError } from "@polka/kernel";
import type { DatabaseProperty, DatabaseValues } from "@polka/contracts";
export const invalid = (message: string): never => {
  throw new DomainError("invalid_database", 400, message);
};
export const conflict = (message: string): never => {
  throw new DomainError("conflict", 409, message);
};
export const missing = (): never => {
  throw new DomainError("not_found", 404, "Реестр или запись недоступны");
};
export function validateValues(properties: DatabaseProperty[], input: DatabaseValues): DatabaseValues {
  const result: DatabaseValues = {};
  for (const [key, value] of Object.entries(input)) {
    const id = key.toLowerCase();
    const p = properties.find((f) => f.id === id);
    if (!p || p.archived) return invalid("Поле отсутствует или скрыто. Обновите поля реестра.");
    if (value === null) {
      result[id] = null;
      continue;
    }
    let ok = false;
    if (p.type === "text") ok = typeof value === "string";
    if (p.type === "number") ok = typeof value === "number" && Number.isFinite(value);
    if (p.type === "checkbox") ok = typeof value === "boolean";
    if (p.type === "person")
      ok =
        typeof value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    if (p.type === "date" && typeof value === "string" && /^(20|21)\d{2}-\d{2}-\d{2}$/.test(value)) {
      const d = new Date(value + "T00:00:00Z");
      ok = !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
    }
    if (p.type === "url" && typeof value === "string") {
      try {
        const u = new URL(value);
        ok = ["http:", "https:"].includes(u.protocol) && !u.username && !u.password;
      } catch {
        ok = false;
      }
    }
    if (p.type === "select")
      ok = typeof value === "string" && p.options.some((o) => o.id === value.toLowerCase() && !o.archived);
    if (p.type === "multiselect")
      ok =
        Array.isArray(value) &&
        new Set(value).size === value.length &&
        value.every((v) => p.options.some((o) => o.id === v && !o.archived));
    if (!ok) invalid("Значение не соответствует типу поля «" + p.name + "»");
    result[id] =
      typeof value === "string" && ["select", "person"].includes(p.type) ? value.toLowerCase() : value;
  }
  return result;
}
export function uniqueNames(names: string[]) {
  if (new Set(names.map((n) => n.toLowerCase())).size !== names.length)
    invalid("Названия не должны повторяться");
}
