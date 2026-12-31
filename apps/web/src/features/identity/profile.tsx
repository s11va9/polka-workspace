import { tr } from "@polka/ui/locale";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BriefcaseBusiness, ChevronRight, UsersRound } from "lucide-react";
import type { Profile, Project } from "@polka/contracts";
import { client, explain } from "../../api.js";
import { State } from "../shared/state.js";
import { PersonAvatar } from "./person-link.js";
import { LanguageSettings } from "./language-settings.js";

export function PersonPage({
  viewer,
  person,
  projects,
}: {
  viewer: Profile;
  person: string;
  projects: Project[];
}) {
  const self = viewer.id === person;
  const profile = useQuery({
    queryKey: ["person", viewer.id, person],
    queryFn: () => client.personProfile(person),
    refetchInterval: 60000,
  });
  if (profile.isPending) return <State kind="loading" title={tr("Открываем профиль…")} />;
  if (profile.isError)
    return (
      <State
        kind="error"
        title={explain(profile.error, tr("Не удалось открыть профиль."))}
        onRetry={() => void profile.refetch()}
      />
    );
  const data = profile.data;
  const common = new Set(data.projectIds);
  const visible = projects.filter((p) => common.has(p.id) && !p.archived);
  return (
    <article className="person-page" aria-label={tr("Сведения о пользователе")}>
      <header>
        <PersonAvatar name={data.name} />
        <div>
          <h2>{data.name}</h2>
          {data.position && <p>{data.position}</p>}
          {self && viewer.email && <p>{viewer.email}</p>}
        </div>
      </header>
      {self && <LanguageSettings profile={viewer} />}
      {viewer.accountType === "internal" && (self || !!data.teams.length) && (
        <section>
          <h3>
            <UsersRound size={17} />
            {self ? tr("Мои команды") : tr("Общие команды")}
            <span>{data.teams.length}</span>
          </h3>
          <div className="person-teams">
            {data.teams.map((t) => (
              <Link className="person-team" key={t.id} to="/" search={{ section: "teams" }}>
                {t.name}
              </Link>
            ))}
            {!data.teams.length && <p>{tr("Пока нет команд")}</p>}
          </div>
        </section>
      )}
      <section>
        <h3>
          <BriefcaseBusiness size={17} />
          {self ? tr("Мои проекты") : tr("Общие проекты")}
          <span>{visible.length}</span>
        </h3>
        {visible.map((p) => (
          <Link className="person-project" key={p.id} to="/" search={{ project: p.id, view: "board" }}>
            {p.name}
            <ChevronRight size={16} />
          </Link>
        ))}
        {!visible.length && <p>{self ? tr("Нет активных проектов") : tr("Нет общих активных проектов")}</p>}
      </section>
    </article>
  );
}
