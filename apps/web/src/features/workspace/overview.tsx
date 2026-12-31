import { currentLanguage, localDateFormat, tr } from "@polka/ui/locale";
import { useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Project, ProjectSummary } from "@polka/contracts";
import { CalendarRange, Flag, Search, ArrowUpRight, CheckCircle2, CircleAlert } from "lucide-react";
import { ShadcnInput as Input, ShadcnButton as Button } from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";
import { FavoriteButton } from "../inbox/personal.js";
import { State } from "../shared/state.js";
import { CreateProject, EmptyShelf } from "./shelf.js";
import { projectState, completion, stateLabels, type ProjectState } from "./project-state.js";
import "./overview.css";
const date = localDateFormat({
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const renderDate = (value?: string | null) =>
  value ? <time dateTime={value}>{date.format(new Date(value)).replace(/ г\.$/, "")}</time> : "—";
const role = {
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
function OverviewCard({
  project,
  summary,
  state,
  me,
}: {
  project: Project;
  summary: ProjectSummary | undefined;
  state: ProjectState | undefined;
  me: string;
}) {
  const pct = completion(summary);
  return (
    <article className="overview-card" data-status={state} aria-label={project.name}>
      <div className="overview-top">
        {state && (
          <span className="overview-state">
            {state === "late" ? (
              <CircleAlert size={14} />
            ) : state === "done" ? (
              <CheckCircle2 size={14} />
            ) : (
              <i />
            )}
            {stateLabels[state]}
          </span>
        )}
        <FavoriteButton me={me} id={project.id} kind="project" />
      </div>
      <h2>
        <Link
          to="/"
          search={{ project: project.id, view: "board" }}
          aria-label={tr("Открыть проект: {0}", project.name)}
        >
          {project.name}
          <ArrowUpRight aria-hidden="true" size={17} />
        </Link>
      </h2>
      <div className="overview-track">
        {state ? (
          <>
            <div>
              {summary?.total ? (
                <>
                  <span>
                    {tr("Завершено")} {summary.completed} {tr("из")} {summary.total}
                  </span>
                  <b>{pct}%</b>
                </>
              ) : (
                <span>{tr("На активных досках пока нет задач")}</span>
              )}
            </div>
            <progress
              value={summary?.completed ?? 0}
              max={summary?.total || 1}
              aria-label={tr("Прогресс проекта ") + project.name}
            />
            <dl>
              <div>
                <dt>
                  <CalendarRange size={14} />
                  {tr("Начало")}
                </dt>
                <dd>{renderDate(summary?.firstStart)}</dd>
              </div>
              <div>
                <dt>
                  <Flag size={14} />
                  {tr("Последний срок")}
                </dt>
                <dd>{renderDate(summary?.lastDue)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <span>{tr("Данные о задачах пока недоступны")}</span>
        )}
      </div>
      <footer>
        <span>{role[project.role]}</span>
        {summary?.firstOpenDue && state === "late" ? (
          <span className="overview-late" title={tr("Первый пропущенный срок среди открытых задач")}>
            {tr("Просрочено ·")} {renderDate(summary.firstOpenDue)}
          </span>
        ) : !!summary?.undated ? (
          <span>
            {tr("Без срока ·")} {summary.undated}
          </span>
        ) : summary?.firstOpenDue ? (
          <span>
            {tr("Ближайший срок ·")} {renderDate(summary.firstOpenDue)}
          </span>
        ) : null}
      </footer>
    </article>
  );
}
export function ProjectsOverview({
  projects,
  me,
  canCreate,
  onProject,
  container,
}: {
  projects: Project[];
  me: string;
  canCreate: boolean;
  onProject: (id: string) => void;
  container: RefObject<HTMLDivElement | null>;
}) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState(""),
    [order, setOrder] = useState("nearest");
  const active = projects.filter((p) => !p.archived);
  const summaries = useQuery({
    queryKey: ["project-summaries", me],
    queryFn: () => client.projectSummaries(),
    refetchInterval: 60000,
    enabled: !!active.length,
  });
  if (!active.length)
    return canCreate ? (
      <EmptyShelf hasArchive={projects.length > 0} onCreated={onProject} />
    ) : (
      <State title={tr("Нет доступных проектов")} kind="empty">
        {tr("Когда вас пригласят в проект, он появится здесь.")}
      </State>
    );
  const byId = new Map(summaries.data?.map((item) => [item.projectId, item]));
  const now = new Date();
  const today = new Date(now.valueOf() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const q = search.trim().toLocaleLowerCase(currentLanguage());
  const items = active
    .map((project) => {
      const summary = byId.get(project.id);
      return { project, summary, state: summaries.isSuccess ? projectState(summary, today) : undefined };
    })
    .filter(
      ({ project, state }) =>
        (!state || !filter || state === filter) &&
        project.name.toLocaleLowerCase(currentLanguage()).includes(q),
    )
    .sort((a, b) => {
      const primary =
        order === "nearest"
          ? (a.summary?.firstOpenDue ?? "z").localeCompare(b.summary?.firstOpenDue ?? "z")
          : order === "progress"
            ? completion(b.summary) - completion(a.summary)
            : 0;
      return primary || a.project.name.localeCompare(b.project.name, currentLanguage(), { numeric: true });
    });
  return (
    <section className="projects-overview" aria-label={tr("Обзор проектов")}>
      <div className="overview-tools">
        <label className="overview-find">
          <Search aria-hidden="true" size={16} />
          <Input
            aria-label={tr("Поиск проектов")}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tr("Название")}
          />
        </label>
        <select
          aria-label={tr("Состояние проектов")}
          disabled={!summaries.isSuccess}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">{tr("Все состояния")}</option>
          {Object.entries(stateLabels).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label={tr("Порядок проектов")} value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="nearest">{tr("Ближайшие сроки")}</option>
          <option value="name">{tr("По названию")}</option>
          <option value="progress">{tr("По прогрессу")}</option>
        </select>
        {canCreate && <CreateProject container={container} primary onCreated={onProject} />}
      </div>
      {summaries.isError && (
        <State
          kind="error"
          title={explain(summaries.error, tr("Не удалось обновить данные о задачах."))}
          onRetry={() => void summaries.refetch()}
        />
      )}
      {summaries.isPending ? (
        <State kind="loading" title={tr("Считаем прогресс…")} />
      ) : items.length ? (
        <>
          <p className="overview-note">
            {tr("Даты и прогресс рассчитаны по задачам на всех активных досках проекта.")}
          </p>
          <div className="overview-cards">
            {items.map((item) => (
              <OverviewCard key={item.project.id} {...item} me={me} />
            ))}
          </div>
        </>
      ) : (
        <div className="overview-no-projects">
          <p>{tr("Проектов с такими условиями нет.")}</p>
          <Button
            variant="outline"
            onClick={() => {
              setFilter("");
              setSearch("");
            }}
          >
            {tr("Сбросить фильтры")}
          </Button>
        </div>
      )}
    </section>
  );
}
