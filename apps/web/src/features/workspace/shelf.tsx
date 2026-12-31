import { currentLanguage, tr, type Language } from "@polka/ui/locale";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { Project } from "@polka/contracts";
import { Archive, Plus } from "lucide-react";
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
import "../identity/roles.css";
import "./shelf.css";

export function ProjectNavigation({
  projects,
  container,
  selectedId,
  canCreate,
  archiveOpen,
  onProject,
  onArchive,
}: {
  projects: Project[] | undefined;
  container: RefObject<HTMLDivElement | null>;
  selectedId: string | undefined;
  canCreate: boolean;
  archiveOpen: boolean;
  onProject: (id: string) => void;
  onArchive: () => void;
}) {
  const active = projects?.filter((project) => !project.archived);
  return (
    <>
      <div className="nav-label">
        {tr("ПРОЕКТЫ")} <span>{active?.length ?? "—"}</span>
      </div>
      <nav className="project-nav" aria-label={tr("Проекты на полке")}>
        {active?.map((project) => (
          <Button
            key={project.id}
            title={project.name}
            variant="ghost"
            className={project.id === selectedId ? "selected" : ""}
            aria-current={project.id === selectedId ? "page" : undefined}
            onClick={() => onProject(project.id)}
          >
            <span>{project.name}</span>
          </Button>
        ))}
        {!!active?.length && canCreate && <CreateProject container={container} onCreated={onProject} />}
      </nav>
      {projects?.some((project) => project.archived) && (
        <Button
          type="button"
          variant="ghost"
          className="project-archive-link"
          aria-current={archiveOpen ? "page" : undefined}
          onClick={onArchive}
        >
          <Archive size={14} aria-hidden="true" />
          {tr("Архив проектов")}
        </Button>
      )}
    </>
  );
}

export function ProjectArchive({ projects }: { projects: Project[] }) {
  const archived = projects.filter((project) => project.archived);
  if (!archived.length) return <State kind="empty" title={tr("Архив проектов пуст.")} />;
  return (
    <ul className="project-archive-list" aria-label={tr("Архивные проекты")}>
      {archived.map((project) => (
        <li key={project.id}>
          <Link to="/" search={{ project: project.id, view: "board" }}>
            {project.name}
          </Link>
        </li>
      ))}
    </ul>
  );
}
// F-006: anyone with an internal account starts a project and becomes its manager.
export function CreateProject({
  onCreated,
  container,
  primary = false,
}: {
  onCreated: (id: string) => void;
  container?: RefObject<HTMLDivElement | null>;
  primary?: boolean;
}) {
  const compact = !!container;
  const cache = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const [open, setOpen] = useState(!compact),
    [name, setName] = useState(""),
    [error, setError] = useState("");
  const create = useMutation({
    mutationFn: (input: { commandId: string; payload: { name: string; initialLanguage: Language } }) =>
      client.createProject(input),
    onSuccess: (project) => {
      setName("");
      setError("");
      setOpen(!compact);
      void cache.invalidateQueries({ queryKey: ["projects"] });
      void cache.invalidateQueries({ queryKey: ["project-summaries"] });
      onCreated(project.id);
    },
    onError: (e) => setError(explain(e, tr("Не удалось создать проект. Проверьте связь и повторите."))),
    onSettled: () => {
      submitting.current = false;
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value || submitting.current) return;
    submitting.current = true;
    // A retry of the same name after a failure reuses the command ID, so it never creates two projects.
    create.mutate(
      create.isError && create.variables.payload.name === value
        ? create.variables
        : { commandId: crypto.randomUUID(), payload: { name: value, initialLanguage: currentLanguage() } },
    );
  };
  const cancel = () => {
    if (create.isPending) return;
    setOpen(false);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const form = (
    <form className="project-create" onSubmit={submit} aria-busy={create.isPending}>
      <label>
        <span>{tr("Название проекта")}</span>
        <Input
          aria-label={tr("Название проекта")}
          placeholder={tr("Например, переезд")}
          maxLength={120}
          value={name}
          disabled={create.isPending}
          autoFocus={compact}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="project-create-actions">
        {compact && (
          <Button type="button" variant="ghost" disabled={create.isPending} onClick={cancel}>
            {tr("Отмена")}
          </Button>
        )}
        <Button type="submit" disabled={create.isPending || !name.trim()}>
          {create.isPending ? tr("Создаём…") : tr("Создать проект")}
        </Button>
      </div>
      {error && (
        <p className="error-message" role="alert" aria-live="assertive">
          {error}
        </p>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {create.isPending ? tr("Создаём проект…") : ""}
      </span>
    </form>
  );
  if (!container) return form;
  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant={primary ? "default" : "ghost"}
        className={primary ? "overview-create" : "project-add"}
        onClick={() => setOpen(true)}
      >
        <Plus size={16} aria-hidden="true" />
        {primary ? tr("Создать проект") : tr("Новый проект")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) cancel();
        }}
      >
        <DialogContent
          container={container}
          finalFocus={trigger}
          className="project-create-dialog"
          closeLabel={tr("Закрыть создание проекта")}
          showCloseButton={!create.isPending}
        >
          <DialogHeader>
            <DialogTitle>{tr("Новый проект")}</DialogTitle>
            <DialogDescription>
              {tr("Вы станете руководителем проекта. Участников можно пригласить позже.")}
            </DialogDescription>
          </DialogHeader>
          {form}
        </DialogContent>
      </Dialog>
    </>
  );
}
export function EmptyShelf({
  onCreated,
  hasArchive = false,
}: {
  onCreated: (id: string) => void;
  hasArchive?: boolean;
}) {
  return (
    <section className="panel">
      <State kind="empty" title={hasArchive ? tr("Активных проектов пока нет.") : tr("Полка пока пуста.")}>
        {hasArchive
          ? tr("Создайте проект или откройте свой архив.")
          : tr("Создайте первый проект — вы станете его руководителем. Проект видят только его участники.")}
      </State>
      <CreateProject onCreated={onCreated} />
    </section>
  );
}
