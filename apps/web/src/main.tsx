import { tr } from "@polka/ui/locale";
import { applyLanguage } from "./app/language.js";
import { loadRuntimeConfig } from "./runtime-config.js";
import "./style.css";
// Keep sign-in available with the built-in Russian strings if a locale chunk is offline.
void Promise.all([loadRuntimeConfig(), applyLanguage("auto").catch(() => undefined)])
  .then(() => import("./app.js"))
  .catch(() => {
    const root = document.getElementById("root");
    if (root) {
      root.className = "login-shell";
      root.textContent = tr("Не удалось открыть ПОЛКУ. Проверьте подключение и настройки сервера.");
    }
  });
