import { tr } from "@polka/ui/locale";
import { useRef, type RefObject } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
import type { Project } from "@polka/contracts";
import {
  ShadcnButton as Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@polka/ui/shadcn";
import { client, explain } from "../../api.js";

export function ProjectArchiveDialog({
  project,
  archived,
  container,
  opener,
  onClose,
  onChanged,
}: {
  project: Project;
  archived: boolean;
  opener: RefObject<HTMLElement | null>;
  onClose: () => void;
  container: RefObject<HTMLDivElement | null>;
  onChanged: (updated: Project) => void;
}) {
  const cache = useQueryClient();
  const busy = useRef(false);
  const command = useRef<Parameters<typeof client.updateProject>[1] | null>(null);
  const mutation = useMutation({
    networkMode: "always",
    mutationFn: (input: Parameters<typeof client.updateProject>[1]) =>
      client.updateProject(project.id, input),
    onSuccess: (updated) => {
      cache.setQueryData<Project[]>(["projects"], (items) =>
        items?.map((item) => (item.id === updated.id ? updated : item)),
      );
      for (const key of ["projects", "my-work", "personal", "search"]) {
        void cache.invalidateQueries({ queryKey: [key] });
      }
      command.current = null;
      onClose();
      onChanged(updated);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status < 500) {
        command.current = null;
        void cache.invalidateQueries({ queryKey: ["projects"] });
      }
    },
    onSettled: () => {
      busy.current = false;
    },
  });
  if (!project.capabilities.includes("administer")) return null;
  const submit = () => {
    if (busy.current) return;
    if (project.archived === archived) {
      command.current = null;
      onClose();
      onChanged(project);
      return;
    }
    if (!command.current) {
      command.current = {
        commandId: crypto.randomUUID(),
        expectedVersion: project.version,
        payload: { archived },
      };
    }
    busy.current = true;
    mutation.mutate(command.current);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !busy.current && onClose()}>
      <DialogContent
        container={container}
        finalFocus={opener}
        className="project-archive-dialog"
        showCloseButton={!mutation.isPending}
      >
        <DialogHeader>
          <DialogTitle>
            {archived ? tr("Переместить проект в архив?") : tr("Восстановить проект?")}
          </DialogTitle>
          <DialogDescription>
            {archived
              ? tr("Проект «{0}» останется доступен участникам для чтения в архиве проектов.", project.name)
              : tr("Проект «{0}» снова появится на полке. Участники смогут продолжить работу.", project.name)}
          </DialogDescription>
        </DialogHeader>
        {mutation.isError && (
          <p className="error-message" role="alert">
            {explain(mutation.error, tr("Не удалось подтвердить изменение. Проверьте связь и повторите."))}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={mutation.isPending} onClick={onClose}>
            {tr("Отмена")}
          </Button>
          <Button disabled={mutation.isPending} onClick={submit}>
            {archived ? tr("Переместить в архив") : tr("Восстановить")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
