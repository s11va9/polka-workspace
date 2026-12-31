import { currentLanguage, tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, UserPlus } from "lucide-react";
import type { Profile, Project, ProjectInvitation } from "@polka/contracts";
import { CreateInvitationSchema } from "@polka/contracts";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { State } from "../shared/state.js";
import "./invitations.css";

const roleLabel = {
  get member() {
    return tr("Участник");
  },
  get guest() {
    return tr("Гость");
  },
};
const stateLabel = {
  get pending_account() {
    return tr("Ждёт учётную запись");
  },
  get pending() {
    return tr("Ждёт ответа");
  },
  get accepted() {
    return tr("Принято");
  },
  get declined() {
    return tr("Отклонено");
  },
  get revoked() {
    return tr("Отозвано");
  },
  get expired() {
    return tr("Истекло");
  },
};
const deliveryLabel = {
  get queued() {
    return tr("Письмо в очереди");
  },
  get sending() {
    return tr("Письмо отправляется");
  },
  get sent() {
    return tr("Письмо отправлено");
  },
  get failed() {
    return tr("Письмо не доставлено");
  },
  get skipped() {
    return tr("Почта не настроена");
  },
};
const date = (value: string) =>
  new Date(value).toLocaleString(currentLanguage(), { dateStyle: "short", timeStyle: "short" });
// A retry after an ambiguous network failure must reuse the same business command. Different
// payload/version gets a new key; terminal success forgets it. No tokens or addresses in localStorage.
function useCommands() {
  const pending = useRef(new Map<string, string>());
  return {
    id(key: string) {
      const id = pending.current.get(key) ?? crypto.randomUUID();
      pending.current.set(key, id);
      return id;
    },
    done(key: string) {
      pending.current.delete(key);
    },
  };
}
export function ProjectInvitations({
  project,
  me,
  container,
}: {
  project: Project;
  me: string;
  container: RefObject<HTMLDivElement | null>;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const commands = useCommands();
  if (!project.capabilities.includes("invite") || project.archived) return null;
  return (
    <>
      <Button
        ref={opener}
        variant="ghost"
        size="icon"
        aria-label={tr("Пригласить")}
        title={tr("Пригласить в проект")}
        onClick={() => setOpen(true)}
      >
        <UserPlus size={18} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={container}
          finalFocus={opener}
          className="shell-invitations-dialog"
          closeLabel={tr("Закрыть приглашения")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Приглашения в проект")}</DialogTitle>
            <DialogDescription>
              {project.name}
              {tr(". Вступление — после входа с подтверждённым адресом.")}
            </DialogDescription>
          </DialogHeader>
          <ProjectInvitationForm key={project.id} project={project} me={me} commands={commands} />
        </DialogContent>
      </Dialog>
    </>
  );
}
function ProjectInvitationForm({
  project,
  me,
  commands,
}: {
  project: Project;
  me: string;
  commands: ReturnType<typeof useCommands>;
}) {
  const cache = useQueryClient();
  const emailInput = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "guest">("member");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const invitations = useQuery({
    queryKey: ["project-invitations", project.id],
    queryFn: () => client.projectInvitations(project.id),
    refetchInterval: 5000,
  });
  const send = useMutation({
    mutationFn: ({
      input,
    }: {
      key: string;
      input: { commandId: string; payload: { email: string; role: "member" | "guest" } };
    }) => client.invite(project.id, input),
    onSuccess: (invitation, { key }) => {
      commands.done(key);
      setEmail("");
      setError("");
      setNotice(
        invitation.state === "pending_account"
          ? tr(
              "Приглашение создано. Администратору передан запрос на учётную запись; она не создаётся автоматически.",
            )
          : tr("Приглашение создано. Письмо поставлено в очередь."),
      );
      void cache.invalidateQueries({ queryKey: ["project-invitations", project.id] });
    },
    onError: (e) => setError(explain(e, tr("Не удалось отправить приглашение. Повторите с тем же адресом."))),
  });
  useEffect(() => {
    if (send.isSuccess && !send.isPending) emailInput.current?.focus();
  }, [send.isSuccess, send.isPending]);
  const revoke = useMutation({
    mutationFn: ({ invitation, key }: { invitation: ProjectInvitation; key: string }) =>
      client.revokeInvitation(project.id, invitation.id, {
        commandId: commands.id(key),
        expectedVersion: invitation.version,
      }),
    onSuccess: (_value, { key }) => {
      commands.done(key);
      setError("");
      setNotice(tr("Приглашение отозвано."));
    },
    onError: (e) => setError(explain(e, tr("Не удалось отозвать приглашение. Повторите позже."))),
    onSettled: () => void cache.invalidateQueries({ queryKey: ["project-invitations", project.id] }),
  });
  const busy = send.isPending || revoke.isPending;
  return (
    <div className="invitation-surface">
      <form
        className="invitation-form"
        aria-busy={busy}
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          const payload = { email: email.trim().toLowerCase(), role };
          const key = `create:${project.id}:${JSON.stringify(payload)}`;
          const input = { commandId: commands.id(key), payload };
          if (!CreateInvitationSchema.safeParse(input).success) {
            setError(tr("Введите корректный адрес почты."));
            return;
          }
          setError("");
          setNotice("");
          send.mutate({ key, input });
        }}
      >
        <label>
          <span>{tr("Электронная почта")}</span>
          <Input
            ref={emailInput}
            autoFocus
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            value={email}
            disabled={busy}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          <span>{tr("Роль")}</span>
          <select
            value={role}
            disabled={busy}
            onChange={(e) => setRole(e.target.value as "member" | "guest")}
          >
            <option value="member">{tr("Участник")}</option>
            <option value="guest">{tr("Гость")}</option>
          </select>
        </label>
        <Button type="submit" disabled={busy}>
          {tr("Отправить приглашение")}
        </Button>
      </form>
      <p className="invitation-note">
        {tr(
          "Приглашение действует 72 часа, для новых пользователей — 7 дней. Отправить повторно можно через минуту. Предыдущее приглашение станет недействительным.",
        )}
      </p>
      {error && (
        <p role="alert" className="shell-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <span className="sr-only" role="status">
        {busy ? tr("Сохраняем приглашение…") : ""}
      </span>
      <h3>{tr("Отправленные приглашения")}</h3>
      {invitations.isPending && <State kind="loading" title={tr("Загружаем приглашения…")} />}
      {invitations.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить приглашения.")}
          onRetry={() => void invitations.refetch()}
          retrying={invitations.isFetching}
        />
      )}
      {invitations.isSuccess && invitations.data.length === 0 && (
        <State kind="empty" title={tr("Приглашений пока нет.")} />
      )}
      {invitations.isSuccess &&
        invitations.data.map((invitation) => (
          <article key={invitation.id} className="invitation-row" data-testid="project-invitation">
            <div>
              <b>{invitation.email}</b>
              <p>
                {roleLabel[invitation.role]} · {stateLabel[invitation.state]}
              </p>
              <small>
                {tr("До")} {date(invitation.expiresAt)} ·{" "}
                {invitation.delivery ? deliveryLabel[invitation.delivery] : tr("Доставка уточняется")}
              </small>
            </div>
            {(invitation.state === "pending" || invitation.state === "pending_account") &&
              (project.capabilities.includes("manage_members") || invitation.inviterId === me) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setNotice("");
                    revoke.mutate({ invitation, key: `revoke:${invitation.id}:${invitation.version}` });
                  }}
                >
                  {tr("Отозвать")}
                </Button>
              )}
          </article>
        ))}
    </div>
  );
}
export function MyInvitations({ profile, onShelf }: { profile: Profile; onShelf: () => void }) {
  const cache = useQueryClient();
  const commands = useCommands();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const invitations = useQuery({ queryKey: ["my-invitations"], queryFn: () => client.myInvitations() });
  const decide = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "decline" }) => {
      const input = { commandId: commands.id(`${action}:${id}`) };
      return action === "accept" ? client.acceptInvitation(id, input) : client.declineInvitation(id, input);
    },
    onSuccess: (value, { id, action }) => {
      commands.done(`${action}:${id}`);
      setError("");
      setNotice(
        value.state === "accepted"
          ? tr("Приглашение принято. Полка обновлена; доступ определяется вашей ролью.")
          : tr("Приглашение отклонено."),
      );
    },
    onError: (e) => setError(explain(e, tr("Не удалось ответить на приглашение. Повторите позже."))),
    onSettled: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["my-invitations"] }),
        cache.invalidateQueries({ queryKey: ["projects"] }),
        cache.invalidateQueries({ queryKey: ["members"] }),
      ]);
    },
  });
  return (
    <section className="panel invitation-surface" aria-label={tr("Мои приглашения")}>
      <div className="panel-heading">
        <div>
          <h2>{tr("Приглашения для вас")}</h2>
          <p>
            {profile.email
              ? tr("Приглашения на адрес {0}", profile.email)
              : tr("У учётной записи нет адреса почты.")}
          </p>
        </div>
        <Mail size={22} aria-hidden="true" />
      </div>
      {error && (
        <p role="alert" className="shell-error">
          {error}
        </p>
      )}
      {notice && (
        <div role="status" className="invitation-notice">
          <p>{notice}</p>
          <Button variant="outline" onClick={onShelf}>
            {tr("К полке")}
          </Button>
        </div>
      )}
      {invitations.isPending && <State kind="loading" title={tr("Загружаем ваши приглашения…")} />}
      {invitations.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить приглашения.")}
          onRetry={() => void invitations.refetch()}
          retrying={invitations.isFetching}
        />
      )}
      {invitations.isSuccess && invitations.data.length === 0 && (
        <State kind="empty" title={tr("Нет активных приглашений.")}>
          {tr("Если приглашение пришло на другой адрес, войдите в Полку с этой почтой.")}
        </State>
      )}
      {invitations.isSuccess &&
        invitations.data.map((invitation) => (
          <article className="invitation-row" key={invitation.id} data-testid="my-invitation">
            <div>
              <h3>{invitation.projectName}</h3>
              <p>
                {tr("Пригласил:")} {invitation.inviterName} · {roleLabel[invitation.role]}
              </p>
              <small>
                {tr("До")} {date(invitation.expiresAt)}
              </small>
            </div>
            <div className="invitation-actions">
              <Button
                disabled={decide.isPending}
                onClick={() => {
                  setNotice("");
                  decide.mutate({ id: invitation.id, action: "accept" });
                }}
              >
                {tr("Принять")}
              </Button>
              <Button
                variant="outline"
                disabled={decide.isPending}
                onClick={() => {
                  setNotice("");
                  decide.mutate({ id: invitation.id, action: "decline" });
                }}
              >
                {tr("Отклонить")}
              </Button>
            </div>
          </article>
        ))}
    </section>
  );
}
export function AccountRequests({ names }: { names: Map<string, string> }) {
  const requests = useQuery({
    queryKey: ["admin", "account-requests"],
    queryFn: () => client.accountRequests(),
  });
  return (
    <section className="panel invitation-surface" aria-label={tr("Запросы на учётные записи")}>
      <div className="panel-heading">
        <div>
          <h2>{tr("Запросы на учётные записи")}</h2>
          <p>
            {tr(
              "Создайте учётную запись с этим адресом в Keycloak. Сведения о проекте здесь не раскрываются.",
            )}
          </p>
        </div>
      </div>
      {requests.isPending && <State kind="loading" title={tr("Загружаем запросы…")} />}
      {requests.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить запросы.")}
          onRetry={() => void requests.refetch()}
          retrying={requests.isFetching}
        />
      )}
      {requests.isSuccess && requests.data.length === 0 && (
        <State kind="empty" title={tr("Запросов пока нет.")} />
      )}
      {requests.isSuccess &&
        requests.data.map((request) => (
          <article className="invitation-row" key={request.email}>
            <div>
              <b>{request.email}</b>
              <p>
                {tr("Пригласил:")} {names.get(request.requestedBy) ?? request.requestedBy.slice(0, 8)}
              </p>
              <small>{date(request.requestedAt)}</small>
            </div>
          </article>
        ))}
    </section>
  );
}
