import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Languages, LoaderCircle } from "lucide-react";
import { ApiError } from "@polka/api-client";
import type { LanguagePreference, Profile } from "@polka/contracts";
import { tr, useLanguage } from "@polka/ui/locale";
import { client, explain } from "../../api.js";
import { browserLanguage, fetchMessages } from "../../app/language.js";

const languages = { en: "English", ru: "Русский", "zh-CN": "简体中文" } as const;

export function LanguageSettings({ profile }: { profile: Profile }) {
  const cache = useQueryClient();
  const active = useLanguage();
  const save = useMutation({
    mutationFn: async (change: { language: LanguagePreference; version: number; commandId: string }) => {
      // Don't change the account if the selected translations cannot be loaded.
      await fetchMessages(change.language === "auto" ? browserLanguage() : change.language);
      return client.updateProfile({
        commandId: change.commandId,
        expectedVersion: change.version,
        payload: { language: change.language },
      });
    },
    onSuccess: async (updated) => {
      await cache.cancelQueries({ queryKey: ["profile"], exact: true });
      cache.setQueryData<Profile>(["profile"], (current) =>
        current?.id === updated.id && current.version <= updated.version ? updated : current,
      );
    },
    onError: () => cache.invalidateQueries({ queryKey: ["profile"], exact: true }),
  });
  const selected = save.isPending ? save.variables.language : profile.language;
  const options = { auto: tr("Как в браузере"), ...languages };
  const conflict = save.error instanceof ApiError && save.error.status === 409;
  return (
    <section className="profile-language">
      <h3 id="profile-language-title">
        <Languages size={18} aria-hidden="true" />
        {tr("Язык интерфейса")}
      </h3>
      <div
        className="profile-language-options"
        role="radiogroup"
        aria-labelledby="profile-language-title"
        aria-busy={save.isPending}
      >
        {(Object.keys(options) as LanguagePreference[]).map((value) => (
          <label key={value} data-selected={selected === value}>
            <input
              type="radio"
              name="interface-language"
              value={value}
              checked={value === selected}
              aria-disabled={save.isPending}
              onChange={() => {
                if (!save.isPending && profile.language !== value)
                  save.mutate({ language: value, version: profile.version, commandId: crypto.randomUUID() });
              }}
            />
            <span lang={value === "auto" ? active : value}>{options[value]}</span>
            {selected === value &&
              (save.isPending ? (
                <LoaderCircle className="animate-spin" size={15} aria-hidden="true" />
              ) : (
                <Check size={15} aria-hidden="true" />
              ))}
          </label>
        ))}
      </div>
      {save.isError ? (
        <p role="alert">
          {conflict
            ? tr("Профиль обновлён в другом окне. Выберите язык ещё раз.")
            : explain(save.error, tr("Не удалось сохранить язык. Попробуйте ещё раз."))}
        </p>
      ) : (
        <p role="status">
          {save.isPending
            ? tr("Сохраняем…")
            : profile.language === "auto"
              ? tr(
                  "Здесь — {0}. Письма Полки приходят на языке последнего использованного браузера.",
                  languages[active],
                )
              : tr("Выбранный язык действует на всех устройствах, в письмах Полки и новых выгрузках.")}
        </p>
      )}
    </section>
  );
}
