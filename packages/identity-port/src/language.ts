import type { Language, LanguagePreference } from "@polka/contracts";
import type { PoolClient } from "@polka/db";
import type { Actor } from "@polka/kernel";

type Preference = {
  interface_language: LanguagePreference;
  browser_language: Language | null;
};

// A worker has no navigator. Resolve only saved, supported codes, never an address,
// a person's name, or the machine locale of the worker.
export function deliveryLanguage(preference?: Preference, fallback: Language = "en"): Language {
  if (!preference) return fallback;
  return preference.interface_language === "auto"
    ? (preference.browser_language ?? fallback)
    : preference.interface_language;
}

// Called after the export admission guard has locked the active actor.
export async function accountLanguage(c: PoolClient, actor: Actor) {
  const result = await c.query<Preference>(
    "SELECT interface_language,browser_language FROM users WHERE id=$1 AND organization_id=$2",
    [actor.id, actor.organizationId],
  );
  return deliveryLanguage(result.rows[0]);
}
