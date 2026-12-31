import { localDateFormat, tr } from "@polka/ui/locale";
import { useState, useRef, type RefObject } from "react";
import { useInfiniteQuery, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, Settings, BellOff } from "lucide-react";
import {
  ShadcnButton as Button,
  ShadcnInput as Input,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@polka/ui/shadcn";
import type { NotificationPreference, NotificationCard } from "@polka/contracts";
import { ApiError } from "@polka/api-client";
import { client, explain } from "../../../api.js";
import "./notifications.css";
const labels = {
  get mention() {
    return tr("Упоминания");
  },
  get task_change() {
    return tr("Изменения задач");
  },
  get reminder() {
    return tr("Напоминания о сроках");
  },
};
const errorText = (e: unknown) => explain(e, tr("Не удалось выполнить действие. Повторите попытку."));
export function NotificationMuteToggle({
  me,
  projectId,
  taskId,
}: {
  me: string;
  projectId: string;
  taskId: string | null;
}) {
  const cache = useQueryClient();
  const queryKey = ["notification-mutes", me, projectId];
  const mutes = useQuery({
    queryKey,
    queryFn: () => client.notificationMutes(projectId),
    staleTime: 30_000,
  });
  const existing = mutes.data?.find((item) => item.taskId === taskId);
  const projectMuted = !!taskId && mutes.data?.some((item) => !item.taskId && item.muted);
  const muted = existing?.muted || projectMuted;
  const mute = useMutation({
    mutationFn: () =>
      client.setNotificationMute({
        commandId: crypto.randomUUID(),
        expectedVersion: existing?.version ?? 1,
        payload: { projectId, taskId, muted: !existing?.muted },
      }),
    onSettled: () => cache.invalidateQueries({ queryKey }),
  });
  const label = projectMuted
    ? tr("Уведомления отключены для всего проекта")
    : taskId
      ? muted
        ? tr("Включить уведомления задачи")
        : tr("Отключить уведомления задачи")
      : muted
        ? tr("Включить уведомления проекта")
        : tr("Отключить уведомления проекта");
  return (
    <>
      <Button
        variant={taskId ? "ghost" : "outline"}
        size={taskId ? "icon" : "default"}
        aria-label={label}
        title={label}
        disabled={!mutes.isSuccess || mute.isPending || projectMuted}
        onClick={() => mute.mutate()}
      >
        {muted ? <BellOff size={16} /> : <Bell size={16} />}
        {!taskId && label}
      </Button>
      {mutes.isError && (
        <div role="alert" className="notification-error">
          {tr("Не удалось загрузить уведомления.")}{" "}
          <Button onClick={() => void mutes.refetch()}>{tr("Повторить")}</Button>
        </div>
      )}
      {mute.isError && (
        <p role="alert" className="notification-error">
          {errorText(mute.error)}
        </p>
      )}
    </>
  );
}
export function NotificationCenter({
  me,
  container,
  onOpen,
  projectId,
}: {
  me: string;
  container: RefObject<HTMLDivElement | null>;
  onOpen: (id: string) => void;
  projectId?: string | undefined;
}) {
  const [open, setOpen] = useState(false),
    [settings, setSettings] = useState(false);
  const cache = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ["notifications", me],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => client.notifications(pageParam ?? undefined),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 30000,
  });
  const prefs = useQuery({
    queryKey: ["notification-preferences", me],
    queryFn: () => client.notificationPreferences(),
    enabled: open && settings,
  });
  const intents = useRef(new Map<string, { commandId: string; expectedVersion: number }>());
  const read = useMutation({
    mutationFn: async (item: NotificationCard) => {
      if (item.readAt) return;
      let intent = intents.current.get(item.id);
      if (!intent || intent.expectedVersion !== item.version) {
        intent = { commandId: crypto.randomUUID(), expectedVersion: item.version };
        intents.current.set(item.id, intent);
      }
      await client.readNotification(item.id, intent);
      intents.current.delete(item.id);
    },
    onSuccess: (_data, item) => {
      void cache.invalidateQueries({ queryKey: ["notifications"] });
      setOpen(false);
      onOpen(item.task.id);
    },
    onError: () => {
      void cache.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  const items = query.data?.pages.flatMap((p) => p.notifications) ?? [],
    unread = query.data?.pages[0]?.unread ?? 0;
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={tr("Уведомления{0}", unread ? tr(", непрочитанных ") + unread : "")}
        className="notification-bell"
        onClick={() => {
          setOpen(true);
          read.reset();
        }}
      >
        <Bell size={18} />
        {unread > 0 && <span className="notification-badge">{unread > 99 ? "99+" : unread}</span>}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          container={container}
          className="notification-dialog"
          closeLabel={tr("Закрыть уведомления")}
        >
          <DialogHeader>
            <DialogTitle>{tr("Уведомления")}</DialogTitle>
            <DialogDescription>
              {tr("Упоминания, изменения и сроки — только из доступных вам задач.")}
            </DialogDescription>
          </DialogHeader>
          <div className="notification-toolbar">
            <Button variant={!settings ? "secondary" : "ghost"} onClick={() => setSettings(false)}>
              {tr("Входящие")} {unread > 0 && `· ${unread}`}
            </Button>
            <Button variant={settings ? "secondary" : "ghost"} onClick={() => setSettings(true)}>
              <Settings size={15} />
              {tr("Настройки")}
            </Button>
          </div>
          {!settings ? (
            <>
              {query.isPending && <p role="status">{tr("Загружаем уведомления…")}</p>}
              {query.isError && (
                <div role="alert">
                  <p>{tr("Не удалось загрузить уведомления.")}</p>
                  <Button variant="outline" onClick={() => void query.refetch()}>
                    {tr("Повторить")}
                  </Button>
                </div>
              )}
              {!query.isPending && !query.isError && items.length === 0 && (
                <div className="notification-empty">
                  <Bell size={26} />
                  <h3>{tr("Пока всё спокойно")}</h3>
                  <p>{tr("Новые события появятся здесь.")}</p>
                </div>
              )}
              {read.isError && <p role="alert">{errorText(read.error)}</p>}
              <ul className="notification-list">
                {items.map((item) => (
                  <li key={item.id} data-unread={!item.readAt}>
                    <span className="notification-kind">
                      {item.readAt ? <Check size={15} /> : <Bell size={15} />} {labels[item.kind]}
                    </span>
                    <Button
                      variant="ghost"
                      className="notification-task"
                      disabled={read.isPending}
                      onClick={() => read.mutate(item)}
                      aria-label={tr("Открыть задачу {0}", item.task.title)}
                    >
                      {item.task.title}
                    </Button>
                    <time dateTime={item.createdAt}>
                      {localDateFormat({
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(item.createdAt))}
                    </time>
                  </li>
                ))}
              </ul>
              {query.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? tr("Загружаем…") : tr("Ещё уведомления")}
                </Button>
              )}
            </>
          ) : (
            <>
              {prefs.isPending && <p role="status">{tr("Открываем настройки…")}</p>}
              {prefs.isError && (
                <div role="alert">
                  {tr("Не удалось загрузить настройки.")}{" "}
                  <Button onClick={() => void prefs.refetch()}>{tr("Повторить")}</Button>
                </div>
              )}
              {prefs.isSuccess && (
                <PreferenceEditor
                  key={me}
                  initial={prefs.data}
                  onSaved={(value) => cache.setQueryData(["notification-preferences", me], value)}
                />
              )}
              {projectId && (
                <div className="notification-mutes">
                  <h3>{tr("Текущий контекст")}</h3>
                  <p>{tr("Отключение действует на новые события, уже полученные остаются во входящих.")}</p>
                  <NotificationMuteToggle me={me} projectId={projectId} taskId={null} />
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
function PreferenceEditor({
  initial,
  onSaved,
}: {
  initial: NotificationPreference;
  onSaved: (value: NotificationPreference) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const pendingIntent = useRef<{ fingerprint: string; commandId: string } | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const { version, ...payload } = draft,
        fingerprint = JSON.stringify(draft);
      if (pendingIntent.current?.fingerprint !== fingerprint)
        pendingIntent.current = { fingerprint, commandId: crypto.randomUUID() };
      return client.updateNotificationPreferences({
        commandId: pendingIntent.current.commandId,
        expectedVersion: version,
        payload,
      });
    },
    onSuccess: (value) => {
      pendingIntent.current = null;
      setDraft(value);
      onSaved(value);
    },
  });
  const reload = useMutation({
    mutationFn: () => client.notificationPreferences(),
    onSuccess: (value) => {
      pendingIntent.current = null;
      setDraft(value);
      onSaved(value);
      save.reset();
    },
  });
  return (
    <form
      className="notification-preferences"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label>
        {tr("Часовой пояс")}
        <Input
          aria-label={tr("Часовой пояс уведомлений")}
          value={draft.timezone}
          disabled={save.isPending || reload.isPending}
          onChange={(e) => {
            setDraft({ ...draft, timezone: e.target.value });
            save.reset();
          }}
          placeholder="UTC"
        />
      </label>
      <p>
        {tr(
          "Сроки проверяются по вашему календарному дню. Напоминание о незавершённой задаче приходит один раз в день.",
        )}
      </p>
      <table>
        <thead>
          <tr>
            <th>{tr("События")}</th>
            <th>{tr("В приложении")}</th>
            <th>{tr("По почте")}</th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(labels) as (keyof typeof labels)[]).map((kind) => (
            <tr key={kind}>
              <th>{labels[kind]}</th>
              {(["inApp", "email"] as const).map((channel) => (
                <td key={channel}>
                  <input
                    type="checkbox"
                    aria-label={`${labels[kind]}: ${channel === "email" ? tr("по почте") : tr("в приложении")}`}
                    disabled={save.isPending || reload.isPending}
                    checked={draft.channels[kind][channel]}
                    onChange={(e) => {
                      setDraft({
                        ...draft,
                        channels: {
                          ...draft.channels,
                          [kind]: { ...draft.channels[kind], [channel]: e.target.checked },
                        },
                      });
                      save.reset();
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {tr(
          "Письма содержат только приглашение открыть ПОЛКУ. Названия и обсуждения остаются внутри приложения.",
        )}
      </p>
      {save.isError && <p role="alert">{errorText(save.error)}</p>}
      {save.isError && save.error instanceof ApiError && save.error.status === 409 && (
        <Button type="button" variant="outline" disabled={reload.isPending} onClick={() => reload.mutate()}>
          {tr("Загрузить актуальные настройки")}
        </Button>
      )}
      {reload.isError && <p role="alert">{errorText(reload.error)}</p>}
      {save.isSuccess && <p role="status">{tr("Настройки сохранены")}</p>}
      <Button type="submit" disabled={save.isPending || reload.isPending}>
        {save.isPending ? tr("Сохраняем…") : tr("Сохранить настройки")}
      </Button>
    </form>
  );
}
