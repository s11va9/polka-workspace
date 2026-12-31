import { currentLanguage, tr, useLanguage } from "@polka/ui/locale";
import { applyLanguage, savedPreference } from "./app/language.js";
import { useCallback, useEffect, useState, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  useRouterState,
  useNavigate,
} from "@tanstack/react-router";
import type { User } from "oidc-client-ts";
import { auth } from "./auth.js";
import { initialTheme } from "./app/theme.js";
import { signInDestination, workspaceSearch } from "./app/workspace-location.js";
import "./style.css";
const Workspace = lazy(() => import("./app/shell.js").then((module) => ({ default: module.Workspace })));
declare const __POLKA_CONCEPT__: boolean;
const TargetInterface = __POLKA_CONCEPT__ ? lazy(() => import("./concept/target-interface.js")) : null;
const query = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });
function App() {
  useLanguage();
  const navigate = useNavigate();
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const subject = useRef<string | null>(null);
  const starting = useRef(false);
  const signIn = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    setError("");
    try {
      await auth.signinRedirect({
        state: {
          returnTo: location.pathname === "/auth/callback" ? "/" : location.pathname + location.search,
        },
        extraQueryParams: { ui_locales: currentLanguage(), kc_locale: currentLanguage() },
      });
    } catch {
      starting.current = false;
      setError(tr("Служба входа недоступна. Проверьте подключение и повторите попытку."));
    }
  }, []);
  useEffect(() => {
    const updateUser = (next: User | null) => {
      const sub = next?.profile.sub ?? null;
      if (subject.current !== sub) {
        query.clear();
        subject.current = sub;
        // A temporary translation download failure must not end the session.
        void applyLanguage(sub ? savedPreference(sub) : "auto").catch(() => undefined);
      }
      setUser(next);
    };
    void (async () => {
      try {
        const current =
          location.pathname === "/auth/callback" ? await auth.signinRedirectCallback() : await auth.getUser();
        if (location.pathname === "/auth/callback") {
          const state = current?.state as { returnTo?: unknown } | undefined;
          await navigate({ ...signInDestination(state?.returnTo), replace: true });
        }
        const valid = current && !current.expired ? current : null;
        updateUser(valid);
        if (!valid) void signIn();
      } catch {
        setError(tr("Не удалось выполнить вход. Попробуйте ещё раз."));
      } finally {
        setReady(true);
      }
    })();
    const loaded = (current: User) => {
      updateUser(current);
      setError("");
    };
    // Keep the workspace and its Y.Doc alive when renewal fails or the token expires.
    const expired = () =>
      setError(tr("Сессия истекла. Открытые документы и черновики остаются в этой вкладке."));
    const failed = () =>
      setError(tr("Сессия не обновилась. Проверьте связь; открытые черновики сохранены в этой вкладке."));
    auth.events.addUserLoaded(loaded);
    auth.events.addAccessTokenExpired(expired);
    auth.events.addSilentRenewError(failed);
    return () => {
      auth.events.removeUserLoaded(loaded);
      auth.events.removeAccessTokenExpired(expired);
      auth.events.removeSilentRenewError(failed);
    };
  }, [navigate, signIn]);
  if (!ready) return <div className="login-shell polka-shell">{tr("Открываем ПОЛКУ…")}</div>;
  if (!user)
    return error ? (
      <main className="polka-shell workspace-load-error" data-theme={initialTheme()}>
        <div>
          <img src="/polka-logo.svg" alt={tr("Полка")} width={36} height={36} />
          <h1>{tr("Не удалось открыть вход")}</h1>
          <p role="alert">{error}</p>
          <button type="button" onClick={() => void signIn()}>
            {tr("Повторить подключение")}
          </button>
        </div>
      </main>
    ) : (
      <div className="login-shell polka-shell" role="status">
        {tr("Открываем ПОЛКУ…")}
      </div>
    );
  return (
    <>
      {error && (
        <div className="error-message" role="alert">
          {error}{" "}
          <button
            type="button"
            className="link-button"
            onClick={() =>
              void auth
                .signinSilent()
                .catch(() =>
                  setError(
                    tr(
                      "Сессия недоступна. Черновики остаются в этой вкладке; повторите подключение после восстановления связи.",
                    ),
                  ),
                )
            }
          >
            {tr("Повторить подключение")}
          </button>
        </div>
      )}
      <Suspense
        fallback={
          <div className="login-shell" role="status">
            {tr("Загружаем рабочее пространство…")}
          </div>
        }
      >
        <Workspace key={user.profile.sub} user={user} />
      </Suspense>
    </>
  );
}
function RootSurface() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  return TargetInterface && pathname === "/concept" ? (
    <Suspense fallback={<div className="login-shell">{tr("Открываем макет ПОЛКИ…")}</div>}>
      <TargetInterface />
    </Suspense>
  ) : (
    <App />
  );
}
function WorkspaceLoadError({ error }: { error: unknown }) {
  const resourceFailed = /dynamically imported|module script|loading.*module|preload.*css/i.test(
    error instanceof Error ? error.message : "",
  );
  return (
    <main className="polka-shell workspace-load-error" data-theme={initialTheme()} role="alert">
      <div>
        <img src="/polka-logo.svg" alt={tr("Полка")} width={36} height={36} />
        <h1>{tr("Не удалось открыть раздел")}</h1>
        <p>
          {resourceFailed
            ? tr("Обновите страницу, чтобы загрузить текущую версию раздела.")
            : tr("Проверьте подключение и откройте страницу ещё раз.")}
        </p>
        <button type="button" onClick={() => window.location.reload()}>
          {tr("Обновить страницу")}
        </button>
      </div>
    </main>
  );
}
const rootRoute = createRootRoute({
  component: RootSurface,
  validateSearch: workspaceSearch,
});
const routes = [
  createRoute({ getParentRoute: () => rootRoute, path: "/" }),
  createRoute({ getParentRoute: () => rootRoute, path: "/auth/callback" }),
  ...(TargetInterface ? [createRoute({ getParentRoute: () => rootRoute, path: "/concept" })] : []),
  createRoute({ getParentRoute: () => rootRoute, path: "/invitations" }),
];
const router = createRouter({
  routeTree: rootRoute.addChildren(routes),
  defaultErrorComponent: WorkspaceLoadError,
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={query}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
