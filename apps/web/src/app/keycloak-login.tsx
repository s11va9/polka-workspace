import { detectLanguage, setLanguage, tr } from "@polka/ui/locale";
import { loginMessages } from "../i18n/login.js";
import { createRoot } from "react-dom/client";
import { LoginDemo } from "./login-demo.js";
import "./login.css";

const language = detectLanguage([document.documentElement.lang]);
setLanguage(language, language === "ru" ? {} : loginMessages[language]);
const demo = document.getElementById("login-demo-root");
if (demo) createRoot(demo).render(<LoginDemo />);

const password = document.querySelector<HTMLInputElement>("#password");
const toggle = document.querySelector<HTMLButtonElement>("#login-password-toggle");
if (password && toggle) {
  toggle.hidden = false;
  toggle.addEventListener("click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.setAttribute("aria-label", show ? tr("Скрыть пароль") : tr("Показать пароль"));
    toggle.setAttribute("aria-pressed", String(show));
  });
}
