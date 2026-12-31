import { currentLanguage, tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, Check, ChevronDown, LogOut, Pencil, Plus, UsersRound, X } from "lucide-react";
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
import type { Colleague, Profile, Team, TeamCommand } from "@polka/contracts";
import { client, explain } from "../../api.js";
import { formatCount } from "../shared/format.js";
import { State } from "../shared/state.js";
import { PersonAvatar, PersonLink } from "./person-link.js";
import { PeopleSearch } from "./people-search.js";
import { reconcileTeam } from "./team-roster.js";
import "./teams.css";

type Operation = { action: "create" } | { action: "update" | "leave" | "archive"; team: Team };
const verb = {
  get create() {
    return tr("Создать команду");
  },
  get update() {
    return tr("Сохранить");
  },
  get leave() {
    return tr("Выйти из команды");
  },
  get archive() {
    return tr("Архивировать");
  },
};
const normalize = (s: string) => s.toLocaleLowerCase(currentLanguage()).trim();
export function Teams({ me }: { me: Profile }) {
  const host = useRef<HTMLDivElement>(null),
    returnTo = useRef<HTMLButtonElement | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["teams", me.id],
    queryFn: () => client.myTeams(),
    refetchInterval: 60000,
  });
  const q = normalize(search);
  const rows = query.data?.filter(
    (team) => normalize(team.name).includes(q) || team.members.some((c) => normalize(c.name).includes(q)),
  );
  const open = (action: Operation, target: HTMLButtonElement) => {
    returnTo.current = target;
    setOperation(action);
  };
  return (
    <section className="teams-page" aria-label={tr("Мои команды")} ref={host}>
      <div className="people-tools">
        {!!query.data?.length && (
          <PeopleSearch label={tr("Найти команду или коллегу")} value={search} onChange={setSearch} />
        )}
        <Button onClick={(e) => open({ action: "create" }, e.currentTarget)}>
          <Plus size={16} />
          {tr("Создать команду")}
        </Button>
      </div>
      {query.isPending ? (
        <State kind="loading" title={tr("Открываем команды…")} />
      ) : query.isError ? (
        <State
          kind="error"
          title={explain(query.error, tr("Не удалось открыть команды."))}
          onRetry={() => void query.refetch()}
        />
      ) : !query.data.length ? (
        <div className="teams-empty">
          <UsersRound size={32} aria-hidden="true" />
          <h2>{tr("Одна команда для разных проектов")}</h2>
          <p>
            {tr(
              "Соберите коллег, с которыми работаете. В каждом проекте команда появится у тех участников, у кого уже есть к нему доступ.",
            )}
          </p>
        </div>
      ) : !rows?.length ? (
        <div className="teams-empty">
          <p>{tr("По вашему запросу ничего не нашлось.")}</p>
          <Button variant="outline" onClick={() => setSearch("")}>
            {tr("Очистить поиск")}
          </Button>
        </div>
      ) : (
        <>
          <p className="teams-note">
            {tr("Команды общие для всей Полки. В каждом проекте видны только его участники.")}
          </p>
          <div className="teams-grid">
            {rows.map((team) => (
              <TeamCard key={team.id} team={team} myId={me.id} open={open} search={q} />
            ))}
          </div>
        </>
      )}
      {operation && (
        <TeamEditor
          operation={operation}
          available={query.isSuccess ? query.data : undefined}
          onReview={(team) => {
            if (operation.action !== "create") setOperation({ action: operation.action, team });
          }}
          me={me}
          host={host}
          returnTo={returnTo}
          close={(saved) => {
            setOperation(null);
            if (saved) setSearch("");
          }}
        />
      )}
    </section>
  );
}
function TeamCard({
  team,
  myId,
  open,
  search,
}: {
  team: Team;
  myId: string;
  open: (action: Operation, target: HTMLButtonElement) => void;
  search: string;
}) {
  const owner = team.ownerId === myId;
  const [expanded, setExpanded] = useState(false);
  const showAll = expanded || !!search;
  const rows = showAll ? team.members : team.members.slice(0, 6);
  return (
    <article className="team-card" aria-label={team.name}>
      <header>
        <div>
          <h2>{team.name}</h2>
          <span>{formatCount(team.members.length, "member")}</span>
        </div>
        <div className="team-actions">
          {owner && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("Изменить команду ") + team.name}
              title={tr("Изменить команду")}
              onClick={(e) => open({ action: "update", team }, e.currentTarget)}
            >
              <Pencil size={16} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={(owner ? tr("Архивировать команду ") : tr("Выйти из команды ")) + team.name}
            title={owner ? tr("Архивировать команду") : tr("Выйти из команды")}
            onClick={(e) => open({ action: owner ? "archive" : "leave", team }, e.currentTarget)}
          >
            {owner ? <Archive size={16} /> : <LogOut size={16} />}
          </Button>
        </div>
      </header>
      <ul>
        {rows.map((person) => (
          <li key={person.id}>
            <PersonLink {...person}>
              <PersonAvatar name={person.name} />
              <span>
                {person.name}
                {person.id === myId && <small> {tr("· вы")}</small>}
              </span>
            </PersonLink>
            {person.id === team.ownerId && <small>{tr("Создатель")}</small>}
          </li>
        ))}
      </ul>
      {team.members.length > 6 && !search && (
        <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? tr("Свернуть") : tr("Показать всех")}
          <ChevronDown size={14} />
        </Button>
      )}
    </article>
  );
}
function TeamEditor({
  operation,
  available,
  onReview,
  me,
  host,
  returnTo,
  close,
}: {
  operation: Operation;
  available: Team[] | undefined;
  onReview: (team: Team) => void;
  me: Profile;
  host: RefObject<HTMLDivElement | null>;
  returnTo: RefObject<HTMLButtonElement | null>;
  close: (saved: boolean) => void;
}) {
  const cache = useQueryClient();
  const team = operation.action === "create" ? null : operation.team;
  const confirmation = operation.action === "leave" || operation.action === "archive";
  const [name, setName] = useState(team?.name ?? "");
  const [members, setMembers] = useState<Colleague[]>(
    () => team?.members ?? [{ id: me.id, name: me.name, position: me.position }],
  );
  const [search, setSearch] = useState(""),
    [debounced, setDebounced] = useState("");
  const title =
    operation.action === "create"
      ? tr("Новая команда")
      : operation.action === "update"
        ? tr("Изменить команду")
        : operation.action === "archive"
          ? tr("Архивировать команду?")
          : tr("Выйти из команды?");
  const selected = new Set(members.map((m) => m.id));
  const latest = team && available?.find((other) => other.id === team.id);
  const stale = team && latest && latest.version !== team.version;
  const missing = !!team && !!available && !latest;
  const canSubmit = !missing && !stale && (confirmation || (!!name.trim() && members.length <= 200));
  const nameInput = useRef<HTMLInputElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 200);
    return () => clearTimeout(timer);
  }, [search]);
  const contacts = useQuery({
    queryKey: ["team-contacts", me.id, debounced],
    queryFn: () => client.teamContacts(debounced),
    enabled: !confirmation,
  });
  const submitting = useRef(false);
  const save = useMutation({
    mutationFn: (input: TeamCommand) => client.changeTeam(input),
    onSuccess: () => {
      for (const key of ["teams", "team-contacts", "project-teams", "person"])
        void cache.invalidateQueries({ queryKey: [key] });
      close(true);
    },
    onError: () => {
      void cache.invalidateQueries({ queryKey: ["teams"] });
    },
    onSettled: () => {
      submitting.current = false;
    },
  });
  const remove = (id: string) => setMembers((previous) => previous.filter((c) => c.id !== id));
  const review = () => {
    if (!team || !latest || submitting.current) return;
    const updated = reconcileTeam(team, latest, name, members);
    setName(updated.name);
    setMembers(updated.members);
    save.reset();
    onReview(latest);
    nameInput.current?.focus();
  };
  const submit = () => {
    if (submitting.current || !canSubmit) return;
    const roster = { name: name.trim(), memberIds: [...selected].sort() };
    const payload: TeamCommand["payload"] =
      operation.action === "create"
        ? { action: "create", ...roster }
        : operation.action === "update"
          ? {
              action: "update",
              teamId: operation.team.id,
              expectedVersion: operation.team.version,
              ...roster,
            }
          : { action: operation.action, teamId: operation.team.id, expectedVersion: operation.team.version };
    submitting.current = true;
    save.mutate({
      payload,
      commandId:
        save.isError && JSON.stringify(payload) === JSON.stringify(save.variables.payload)
          ? save.variables.commandId
          : crypto.randomUUID(),
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) close(false);
      }}
    >
      <DialogContent
        container={host}
        className="team-dialog"
        finalFocus={returnTo}
        initialFocus={confirmation ? cancel : nameInput}
        showCloseButton={!save.isPending}
        closeLabel={tr("Закрыть окно команды")}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {operation.action === "archive"
              ? tr(
                  "Команда «{0}» исчезнет из списка и всех проектов. Доступ участников к проектам сохранится.",
                  team?.name,
                )
              : operation.action === "leave"
                ? tr("Вы покинете команду «{0}». Доступ к проектам сохранится.", team?.name)
                : tr(
                    "Добавляйте коллег из общих проектов и команд. Состав команды не меняет права доступа к проектам.",
                  )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="team-editor"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          aria-busy={save.isPending}
        >
          {!confirmation && (
            <>
              <label className="team-name">
                {tr("Название команды")}
                <Input
                  ref={nameInput}
                  value={name}
                  type="text"
                  maxLength={80}
                  required
                  placeholder={tr("Например, редакция")}
                  disabled={save.isPending}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <div>
                <p className="team-picked-title" aria-live="polite">
                  {tr("В команде ·")} {members.length} {tr("из 200")}
                </p>
                <div className="team-picked">
                  {members.map((person) =>
                    person.id === me.id ? (
                      <span className="person-team" key={me.id}>
                        {me.name} {tr("· вы")}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="person-team"
                        key={person.id}
                        disabled={save.isPending}
                        aria-label={tr("Убрать из команды: ") + person.name}
                        onClick={() => remove(person.id)}
                      >
                        {person.name}
                        <X size={13} />
                      </button>
                    ),
                  )}
                </div>
              </div>
              <PeopleSearch
                label={tr("Найти коллегу")}
                value={search}
                onChange={setSearch}
                disabled={save.isPending}
              />
              <div className="team-options" role="group" aria-label={tr("Коллеги")}>
                {search.trim() !== debounced || contacts.isPending ? (
                  <p role="status">{tr("Ищем коллег…")}</p>
                ) : contacts.isError ? (
                  <State
                    kind="error"
                    title={tr("Не удалось загрузить список коллег.")}
                    onRetry={() => void contacts.refetch()}
                  />
                ) : !contacts.data.contacts.length ? (
                  <p>
                    {debounced
                      ? tr("Коллеги с таким именем не найдены.")
                      : tr("Пока нет коллег из общих проектов или команд.")}
                  </p>
                ) : (
                  <>
                    {contacts.data.contacts.map((person) => {
                      const checked = selected.has(person.id);
                      return (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          aria-label={person.name}
                          disabled={save.isPending || (!checked && members.length >= 200)}
                          key={person.id}
                          onClick={() =>
                            checked ? remove(person.id) : setMembers((previous) => [...previous, person])
                          }
                        >
                          <PersonAvatar name={person.name} />
                          <span>
                            {person.name}
                            {person.position && <small>{person.position}</small>}
                          </span>
                          <i>{checked && <Check size={14} />}</i>
                        </button>
                      );
                    })}
                    {contacts.data.more && <p>{tr("Показаны первые 50 коллег. Уточните имя.")}</p>}
                  </>
                )}
              </div>
            </>
          )}
          {!save.isPending && missing && <p role="alert">{tr("Команда больше не доступна.")}</p>}
          {!save.isPending && stale && latest && (
            <div className="team-review" role="alert">
              <p>
                {tr(
                  "Команда изменилась. Сейчас в «{0}» {1}.",
                  latest.name,
                  formatCount(latest.members.length, "member"),
                )}
              </p>
              {!confirmation && (
                <p>{tr("Ваши правки останутся в форме. Проверьте состав перед сохранением.")}</p>
              )}
              <Button type="button" variant="outline" onClick={review}>
                {tr("Обновить состав")}
              </Button>
            </div>
          )}
          {!confirmation && members.length > 200 && (
            <p className="error-message" role="alert">
              {tr("В команде может быть до 200 человек. Уберите лишних участников перед сохранением.")}
            </p>
          )}
          {save.isError && !stale && !missing && (
            <p role="alert" className="error-message">
              {explain(save.error, tr("Не удалось сохранить команду. Проверьте подключение и повторите."))}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              ref={cancel}
              variant="ghost"
              onClick={() => close(false)}
              disabled={save.isPending}
            >
              {tr("Отмена")}
            </Button>
            <Button
              type="submit"
              variant={confirmation ? "destructive" : "default"}
              disabled={save.isPending || !canSubmit}
            >
              {save.isPending ? tr("Сохраняем…") : verb[operation.action]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
