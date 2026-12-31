import { currentLanguage, tr } from "@polka/ui/locale";
import { useRef, useState } from "react";
import { ChevronDown, Settings2, LogOut, UserMinus } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@polka/ui/shadcn";
import type { Member, Project, ProjectRole } from "@polka/contracts";
import { client, explain } from "../../api.js";
import { State } from "../shared/state.js";
import { PersonLink, PersonAvatar } from "./person-link.js";
import { PeopleSearch } from "./people-search.js";
import { formatCount } from "../shared/format.js";
import "./roles.css";
import "./members.css";
export const roleLabel: Record<ProjectRole, string> = {
  get manager() {
    return tr("Руководитель");
  },
  get member() {
    return tr("Участник");
  },
  get guest() {
    return tr("Гость");
  },
};
const rightLabel: Record<string, string> = {
  get invite() {
    return tr("приглашает");
  },
  get share() {
    return tr("делится");
  },
  get export() {
    return tr("выгружает");
  },
  get create() {
    return tr("создаёт");
  },
  get edit_fields() {
    return tr("правит");
  },
  get change_status() {
    return tr("меняет статус");
  },
  get manage_structure() {
    return tr("колонки");
  },
  get comment() {
    return tr("комментирует");
  },
  get attach() {
    return tr("файлы");
  },
};
// F-007: who is in the project and who answers for what. Managers change roles, rights and project
// positions; anyone may leave; the server keeps at least one active manager.
export function Members({
  project,
  me,
  internal,
  online,
  onLeft,
}: {
  project: Project;
  me: string;
  internal: boolean;
  online: string[] | null;
  onLeft: () => void;
}) {
  const [search, setSearch] = useState(""),
    [role, setRole] = useState(""),
    [team, setTeam] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const teams = useQuery({
    queryKey: ["project-teams", project.id],
    queryFn: () => client.projectTeams(project.id),
    enabled: internal,
    refetchInterval: 60000,
  });

  const cache = useQueryClient();
  const [error, setError] = useState(""),
    [removing, setRemoving] = useState<Member | null>(null),
    [removeError, setRemoveError] = useState("");
  const dialogContainer = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const cancelFocus = useRef<HTMLButtonElement>(null);
  const members = useQuery({ queryKey: ["members", project.id], queryFn: () => client.members(project.id) });
  const manage = !project.archived && project.capabilities.includes("manage_members");
  const groups = new Map<string, { id: string; name: string }[]>();
  if (teams.isSuccess)
    for (const group of teams.data)
      for (const id of group.memberIds) {
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id)!.push(group);
      }
  const q = search.trim().toLocaleLowerCase(currentLanguage());
  const selectedTeam =
    teams.isSuccess && (team === "none" || teams.data.some((t) => t.id === team)) ? team : "";
  const filtered = members.isSuccess
    ? members.data.filter((person) => {
        const assigned = groups.get(person.userId) ?? [];
        return (
          (!q ||
            [person.name, person.position, ...assigned.map((t) => t.name)].some((v) =>
              v?.toLocaleLowerCase(currentLanguage()).includes(q),
            )) &&
          (!role || role === person.role) &&
          (!selectedTeam ||
            (selectedTeam === "none" ? !assigned.length : assigned.some((t) => t.id === selectedTeam)))
        );
      })
    : [];
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ["members", project.id] });
    void cache.invalidateQueries({ queryKey: ["projects"] });
    for (const key of ["project-teams", "team-contacts", "person"])
      void cache.invalidateQueries({ queryKey: [key] });
  };
  const update = useMutation({
    mutationFn: ({
      member,
      payload,
    }: {
      member: Member;
      payload: Parameters<typeof client.updateMember>[2]["payload"];
    }) =>
      client.updateMember(project.id, member.userId, {
        commandId: crypto.randomUUID(),
        expectedVersion: member.version,
        payload,
      }),
    onSuccess: () => {
      setError("");
      refresh();
    },
    onError: (e) => {
      setError(explain(e, tr("Не удалось изменить участника.")));
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (member: Member) =>
      client.removeMember(project.id, member.userId, {
        commandId: crypto.randomUUID(),
        expectedVersion: member.version,
      }),
    onSuccess: (_, member) => {
      setRemoveError("");
      returnFocus.current = heading.current;
      setRemoving(null);
      refresh();
      if (member.userId === me) onLeft();
    },
    onError: (e) => {
      setRemoveError(explain(e, tr("Не удалось исключить участника. Повторите попытку.")));
      refresh();
    },
  });
  const busy = update.isPending || remove.isPending;
  const removalTarget =
    members.data?.find((m) => m.userId === removing?.userId) ??
    (members.data === undefined ? removing : null);
  const changeDialog = (open: boolean) => {
    if (!open && !remove.isPending) {
      setRemoving(null);
      setRemoveError("");
    }
  };
  return (
    <section className="project-people" aria-label={tr("Участники проекта")}>
      <h2 className="sr-only" ref={heading} tabIndex={-1}>
        {tr("Участники")}
      </h2>
      <div className="people-tools">
        <PeopleSearch label={tr("Найти участника")} value={search} onChange={setSearch} />
        <select aria-label={tr("Роль в проекте")} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">{tr("Все роли")}</option>
          {Object.entries(roleLabel).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
        {teams.isSuccess && !!teams.data.length && (
          <select
            aria-label={tr("Команда в проекте")}
            value={selectedTeam}
            onChange={(e) => setTeam(e.target.value)}
          >
            <option value="">{tr("Все команды")}</option>
            {teams.data.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.memberIds.length}
              </option>
            ))}
            <option value="none">{tr("Без команды")}</option>
          </select>
        )}
        {members.isSuccess && (
          <span className="people-total" role="status">
            {formatCount(filtered.length, "member")}
          </span>
        )}
      </div>
      {internal && teams.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить команды.")}
          onRetry={() => void teams.refetch()}
        />
      )}
      {error && (
        <p className="error-message" role="alert" aria-live="assertive">
          {error}
        </p>
      )}
      {members.isPending && <State kind="loading" title={tr("Загружаем участников…")} />}
      {members.isError && (
        <State
          kind="error"
          title={tr("Не удалось загрузить участников.")}
          onRetry={() => void members.refetch()}
          retrying={members.isFetching}
          retryLabel={tr("Повторить загрузку участников")}
        />
      )}
      {members.isSuccess && members.data.length === 0 && (
        <State kind="empty" title={tr("В проекте пока нет участников.")} />
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {busy ? tr("Сохраняем изменения участников…") : ""}
      </span>
      {members.isSuccess && members.data.length > 0 && filtered.length === 0 && (
        <div className="people-empty">
          <p>{tr("Никто не подходит под эти условия.")}</p>
          <Button
            variant="outline"
            onClick={() => {
              setRole("");
              setSearch("");
              setTeam("");
            }}
          >
            {tr("Сбросить фильтры")}
          </Button>
        </div>
      )}
      {filtered.length > 0 && (
        <div className="people-list">
          {filtered.map((m) => {
            const present = m.active && !!online?.includes(m.userId);
            const isMe = m.userId === me;
            const expanded = editing === m.userId;
            const person = (
              <>
                <PersonAvatar name={m.name} online={present} />
                <span>
                  {m.name}
                  {isMe && <small> {tr("· вы")}</small>}
                  {m.position && <span className="person-position">{m.position}</span>}
                </span>
              </>
            );
            const assigned = groups.get(m.userId) ?? [];
            return (
              <article
                className="people-row"
                key={m.userId}
                data-testid="member-row"
                data-expanded={expanded}
              >
                <div className="people-id">
                  {m.active ? (
                    <PersonLink id={m.userId} name={m.name} online={present}>
                      {person}
                    </PersonLink>
                  ) : (
                    <span className="person-link">{person}</span>
                  )}
                </div>
                <div className="people-teams">
                  {assigned.map((t) => (
                    <button
                      type="button"
                      key={t.id}
                      className="person-team"
                      title={tr("Участники команды ") + t.name}
                      aria-pressed={selectedTeam === t.id}
                      onClick={() => setTeam(selectedTeam === t.id ? "" : t.id)}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
                <span className="people-role" data-role={m.role}>
                  {roleLabel[m.role]}
                </span>
                <span className="people-presence" data-online={present}>
                  {!m.active ? tr("Отключён") : present ? tr("В сети") : online ? tr("Не в сети") : "—"}
                </span>
                {(manage || isMe) && (
                  <Button
                    aria-expanded={expanded}
                    aria-controls={expanded ? "access-" + m.userId : undefined}
                    type="button"
                    className="member-settings"
                    aria-label={tr("Настройки участника ") + m.name}
                    title={tr("Доступ к проекту")}
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setEditing(expanded ? null : m.userId);
                    }}
                  >
                    {expanded ? <ChevronDown size={17} /> : <Settings2 size={17} />}
                  </Button>
                )}
                {expanded && (manage || isMe) && (
                  <div className="people-access" id={"access-" + m.userId}>
                    {manage && (
                      <MemberControls
                        member={m}
                        busy={busy}
                        onChange={(payload) => update.mutate({ member: m, payload })}
                      />
                    )}
                    {(m.granted.length > 0 || m.denied.length > 0) && (
                      <p>
                        {m.granted.length > 0 &&
                          tr("Дополнительно — ") + m.granted.map((g) => rightLabel[g]).join(", ")}
                        {m.granted.length > 0 && m.denied.length > 0 && " · "}
                        {m.denied.length > 0 &&
                          tr("Ограничения — ") + m.denied.map((d) => rightLabel[d]).join(", ")}
                      </p>
                    )}
                    <Button
                      type="button"
                      className="member-remove"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={(e) => {
                        returnFocus.current = e.currentTarget;
                        setRemoveError("");
                        setRemoving(m);
                      }}
                    >
                      {isMe ? <LogOut size={15} /> : <UserMinus size={15} />}
                      {isMe ? tr("Выйти") : tr("Исключить")}
                    </Button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
      <div ref={dialogContainer} className="shell-dialog-host" />
      <Dialog open={removing !== null} onOpenChange={changeDialog}>
        <DialogContent
          container={dialogContainer}
          initialFocus={cancelFocus}
          finalFocus={returnFocus}
          showCloseButton={!remove.isPending}
          className="shell-confirm-dialog"
          aria-busy={remove.isPending}
        >
          <DialogHeader>
            <DialogTitle>
              {removing?.userId === me
                ? tr("Выйти из проекта?")
                : tr("Исключить {0} из проекта?", removing?.name ?? tr("участника"))}
            </DialogTitle>
            <DialogDescription>
              {removing?.userId === me
                ? tr("Вы потеряете доступ к задачам и документам проекта.")
                : tr("Участник потеряет доступ к задачам и документам проекта.")}{" "}
              {tr("В проекте должен оставаться хотя бы один активный руководитель.")}
            </DialogDescription>
          </DialogHeader>
          {removeError && (
            <p className="error-message" role="alert" aria-live="assertive">
              {removeError}
            </p>
          )}
          {removing && !removalTarget && members.isSuccess && (
            <p role="status" aria-live="polite">
              {tr("Этот участник больше не состоит в проекте.")}
            </p>
          )}
          <span className="sr-only" role="status" aria-live="polite">
            {remove.isPending ? tr("Изменяем доступ к проекту…") : ""}
          </span>
          <DialogFooter>
            <Button
              ref={cancelFocus}
              type="button"
              variant="outline"
              disabled={remove.isPending}
              onClick={() => changeDialog(false)}
            >
              {tr("Отмена")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy || !removalTarget || (!manage && removalTarget.userId !== me)}
              onClick={() => {
                if (removalTarget && !busy && (manage || removalTarget.userId === me))
                  remove.mutate(removalTarget);
              }}
            >
              {removing?.userId === me ? tr("Выйти из проекта") : tr("Исключить участника")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
function MemberControls({
  member,
  busy,
  onChange,
}: {
  member: Member;
  busy: boolean;
  onChange: (payload: { role?: ProjectRole; position?: string | null }) => void;
}) {
  // The manager fills in a position only while the person's profile has none.
  const editable = member.projectPosition !== null || member.position === null;
  const [position, setPosition] = useState(member.projectPosition ?? "");
  return (
    <div className="member-controls">
      {editable && (
        <form
          aria-busy={busy}
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) onChange({ position: position.trim() || null });
          }}
        >
          <Input
            aria-label={tr("Должность {0} в проекте", member.name)}
            placeholder={tr("Должность")}
            maxLength={120}
            value={position}
            disabled={busy}
            onChange={(e) => setPosition(e.target.value)}
          />
          <Button
            type="submit"
            aria-label={tr("Сохранить должность {0} в проекте", member.name)}
            disabled={busy || position.trim() === (member.projectPosition ?? "")}
          >
            {tr("Сохранить")}
          </Button>
        </form>
      )}
      <label>
        <span>{tr("Роль")}</span>
        <select
          aria-label={tr("Роль {0}", member.name)}
          value={member.role}
          disabled={busy}
          onChange={(e) => onChange({ role: e.target.value as ProjectRole })}
        >
          <option value="manager">{tr("Руководитель")}</option>
          <option value="member">{tr("Участник")}</option>
          <option value="guest">{tr("Гость")}</option>
        </select>
      </label>
    </div>
  );
}
