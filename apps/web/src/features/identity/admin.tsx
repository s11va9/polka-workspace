import { currentLanguage, tr } from "@polka/ui/locale";
import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShadcnButton as Button, ShadcnInput as Input } from "@polka/ui/shadcn";
import type { AdminUser, GlobalRole, Profile } from "@polka/contracts";
import { client, explain } from "../../api.js";
import { State } from "../shared/state.js";
import { AccountRequests } from "../invitations/invitations.js";
import "./roles.css";
const globalRoleLabel: Record<GlobalRole, string> = {
  get superuser() {
    return tr("Суперпользователь");
  },
  get admin() {
    return tr("Администратор");
  },
  get user() {
    return tr("Пользователь");
  },
};
const actionLabel: Record<string, string> = {
  get "user.provisioned"() {
    return tr("первый вход");
  },
  get "user.disabled"() {
    return tr("учётная запись отключена");
  },
  get "user.enabled"() {
    return tr("учётная запись включена");
  },
  get "user.role_changed"() {
    return tr("изменена глобальная роль");
  },
  get "user.role_granted"() {
    return tr("выдана роль суперпользователя");
  },
  get "user.account_type_changed"() {
    return tr("изменён тип учётной записи");
  },
  get "superuser.bootstrap_pending"() {
    return tr("ожидается первый суперпользователь");
  },
  get "session.revoked"() {
    return tr("выход из системы");
  },
  get "project.created"() {
    return tr("создан проект");
  },
  get "project.renamed"() {
    return tr("проект переименован");
  },
  get "project.archived"() {
    return tr("проект в архиве");
  },
  get "project.restored"() {
    return tr("проект восстановлен");
  },
  get "project.member_changed"() {
    return tr("изменён участник проекта");
  },
  get "project.member_removed"() {
    return tr("участник исключён");
  },
  get "project.member_left"() {
    return tr("участник вышел");
  },
  get "project.manager_assigned"() {
    return tr("администратор назначил руководителя");
  },
  get "task.created"() {
    return tr("создана задача");
  },
  get "task.updated"() {
    return tr("изменена задача");
  },
};
const short = (id: string) => id.slice(0, 8);
// F-005/F-007: accounts, projects without an active manager and the journal. Administrators never see
// project names, members or content here — only IDs and people.
export function Administration({ profile }: { profile: Profile }) {
  const users = useQuery({ queryKey: ["admin", "users"], queryFn: () => client.users() });
  const names = new Map(users.data?.map((u) => [u.id, u.name]));
  return (
    <>
      <Users
        profile={profile}
        users={users.data}
        loading={users.isPending}
        failed={users.isError}
        retrying={users.isFetching}
        onRetry={() => void users.refetch()}
      />
      <AccountRequests names={names} />
      <Unmanaged users={users.data ?? []} />
      <Journal names={names} />
    </>
  );
}
function Users({
  profile,
  users,
  loading,
  failed,
  retrying,
  onRetry,
}: {
  profile: Profile;
  users: AdminUser[] | undefined;
  loading: boolean;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const change = useMutation({
    mutationFn: ({
      user,
      payload,
    }: {
      user: AdminUser;
      payload: { enabled?: boolean; globalRole?: GlobalRole };
    }) =>
      client.updateUser(user.id, { commandId: crypto.randomUUID(), expectedVersion: user.version, payload }),
    onSuccess: () => setError(""),
    onError: (e) => setError(explain(e, tr("Не удалось изменить учётную запись."))),
    onSettled: () => void cache.invalidateQueries({ queryKey: ["admin"] }),
  });
  const superuser = profile.globalRole === "superuser";
  // Mirrors the server rule: an administrator manages ordinary users only.
  const manageable = (user: AdminUser) => user.id !== profile.id && (superuser || user.globalRole === "user");
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{tr("Пользователи")}</h2>
          <p>{tr("Сотрудники и доступ к рабочему пространству")}</p>
        </div>
        <span className="pill">{globalRoleLabel[profile.globalRole]}</span>
      </div>
      {error && (
        <p className="error-message" role="alert" aria-live="assertive">
          {error}
        </p>
      )}
      {loading && <State kind="loading" title={tr("Загружаем пользователей…")} />}
      {failed && (
        <State
          kind="error"
          title={tr("Не удалось загрузить пользователей.")}
          onRetry={onRetry}
          retrying={retrying}
          retryLabel={tr("Повторить загрузку пользователей")}
        />
      )}
      {!loading && !failed && users?.length === 0 && (
        <State kind="empty" title={tr("Пользователей пока нет.")} />
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {change.isPending ? tr("Изменяем учётную запись…") : ""}
      </span>
      <div className="member-list">
        {users?.map((u) => (
          <div className="member-row" key={u.id} data-testid="user-row">
            <span className="avatar">{u.name.charAt(0) || "?"}</span>
            <div className="member-name">
              <b>
                {u.name}
                {!u.enabled && <small className="muted"> {tr("· отключён")}</small>}
              </b>
              <small>
                {u.email ?? tr("адрес не указан")} ·{" "}
                {u.accountType === "internal" ? tr("внутренний") : tr("внешний")}
              </small>
            </div>
            {superuser && u.id !== profile.id ? (
              <label>
                <span className="sr-only">
                  {tr("Глобальная роль")} {u.name}
                </span>
                <select
                  value={u.globalRole}
                  disabled={change.isPending}
                  onChange={(e) =>
                    change.mutate({ user: u, payload: { globalRole: e.target.value as GlobalRole } })
                  }
                >
                  {Object.entries(globalRoleLabel).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="role-label">{globalRoleLabel[u.globalRole]}</span>
            )}
            {manageable(u) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={change.isPending}
                onClick={() => change.mutate({ user: u, payload: { enabled: !u.enabled } })}
              >
                {u.enabled ? tr("Отключить") : tr("Включить")}
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
function Unmanaged({ users }: { users: AdminUser[] }) {
  const cache = useQueryClient();
  const projects = useQuery({ queryKey: ["admin", "unmanaged"], queryFn: () => client.unmanagedProjects() });
  const [projectId, setProjectId] = useState(""),
    [userId, setUserId] = useState(""),
    [reason, setReason] = useState(""),
    [message, setMessage] = useState("");
  const assign = useMutation({
    mutationFn: () =>
      client.assignManager(projectId, {
        commandId: crypto.randomUUID(),
        payload: { userId, reason: reason.trim() },
      }),
    onSuccess: () => {
      setMessage(tr("Руководитель назначен."));
      setProjectId("");
      setReason("");
    },
    onError: (e) => setMessage(explain(e, tr("Не удалось назначить руководителя."))),
    onSettled: () => void cache.invalidateQueries({ queryKey: ["admin"] }),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (projectId && userId && reason.trim() && !assign.isPending) {
      setMessage("");
      assign.mutate();
    }
  };
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{tr("Проекты без руководителя")}</h2>
          <p>{tr("Только идентификаторы: названия и содержимое администратору не показываются")}</p>
        </div>
      </div>
      {projects.isPending && <State kind="loading" title={tr("Загружаем проекты без руководителя…")} />}
      {projects.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить проекты без руководителя.")}
          onRetry={() => void projects.refetch()}
          retrying={projects.isFetching}
          retryLabel={tr("Повторить загрузку проектов")}
        />
      )}
      {projects.isSuccess && projects.data.length === 0 && (
        <State kind="empty" title={tr("У всех проектов есть активный руководитель.")} />
      )}
      {!!projects.data?.length && (
        <form className="assign-form" onSubmit={submit} aria-busy={assign.isPending}>
          <label>
            {tr("Проект")}
            <select
              value={projectId}
              disabled={assign.isPending}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">{tr("Выберите")}</option>
              {projects.data.map((p) => (
                <option key={p.projectId} value={p.projectId}>
                  {p.projectId}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("Новый руководитель (участник проекта)")}
            <select
              value={userId}
              disabled={assign.isPending || users.length === 0}
              onChange={(e) => setUserId(e.target.value)}
            >
              <option value="">{tr("Выберите")}</option>
              {users
                .filter((u) => u.enabled)
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {tr("Причина (попадёт в журнал)")}
            <Input
              maxLength={500}
              value={reason}
              disabled={assign.isPending}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <Button type="submit" disabled={assign.isPending || !projectId || !userId || !reason.trim()}>
            {tr("Назначить")}
          </Button>
        </form>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {assign.isPending ? tr("Назначаем руководителя…") : ""}
      </span>
      {message && (
        <p
          className={assign.isError ? "error-message" : "shell-message"}
          role={assign.isError ? "alert" : "status"}
          aria-live={assign.isError ? "assertive" : "polite"}
        >
          {message}
        </p>
      )}
    </section>
  );
}
function Journal({ names }: { names: Map<string, string> }) {
  const journal = useInfiniteQuery({
    queryKey: ["admin", "audit"],
    queryFn: ({ pageParam }) => client.audit(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const who = (id: string | null) => (id ? (names.get(id) ?? short(id)) : tr("система"));
  const entries = journal.data?.pages.flatMap((page) => page.entries) ?? [];
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>{tr("Журнал")}</h2>
          <p>{tr("Тип события, время, автор и идентификатор объекта. Хранится три месяца")}</p>
        </div>
      </div>
      {journal.isPending && <State kind="loading" title={tr("Загружаем журнал…")} />}
      {journal.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить журнал.")}
          onRetry={() => void journal.refetch()}
          retrying={journal.isFetching}
          retryLabel={tr("Повторить загрузку журнала")}
        />
      )}
      {journal.isSuccess && entries.length === 0 && (
        <State kind="empty" title={tr("В журнале пока нет событий.")} />
      )}
      <div className="journal">
        {entries.map((e) => (
          <div className="journal-row" key={e.id} data-testid="journal-row">
            <time dateTime={e.occurredAt}>{new Date(e.occurredAt).toLocaleString(currentLanguage())}</time>
            <span>{who(e.actorId)}</span>
            <b>{actionLabel[e.action] ?? e.action}</b>
            <small>
              {e.objectType} {short(e.objectId)}
              {e.targetUserId && " → " + who(e.targetUserId)}
              {e.reason && " · " + e.reason}
            </small>
          </div>
        ))}
      </div>
      {journal.hasNextPage && (
        <Button
          type="button"
          variant="ghost"
          disabled={journal.isFetchingNextPage}
          onClick={() => void journal.fetchNextPage()}
        >
          {tr("Показать ещё")}
        </Button>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {journal.isFetchingNextPage ? tr("Загружаем следующие события…") : ""}
      </span>
    </section>
  );
}
