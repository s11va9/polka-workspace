import { localDateFormat, tr } from "@polka/ui/locale";
import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ShadcnButton as Button, ShadcnInput as Input } from "@polka/ui/shadcn";
import {
  SubmitMilestoneReviewSchema,
  type MilestoneReviewEntry,
  type SubmitMilestoneReview,
} from "@polka/contracts";
import { client, explain } from "../../api.js";
import { PersonLink } from "../identity/person-link.js";
import { useCommand } from "../../app/use-command.js";
import "./milestone-review.css";

const decisions = {
  get pending() {
    return tr("Ожидает приёмки");
  },
  get accepted() {
    return tr("Принято");
  },
  get changes_requested() {
    return tr("На доработку");
  },
} as const;
const timestamp = localDateFormat({ dateStyle: "medium", timeStyle: "short" });

function Entry({ entry }: { entry: MilestoneReviewEntry }) {
  return (
    <article className="milestone-entry">
      <strong>{decisions[entry.decision]}</strong>
      <p>
        <PersonLink id={entry.authorId} name={entry.authorName} /> ·{" "}
        <time dateTime={entry.decidedAt}>{timestamp.format(new Date(entry.decidedAt))}</time>
      </p>
      <dl>
        <dt>{tr("Критерий")}</dt>
        <dd>{entry.criterion}</dd>
        {entry.actual && (
          <>
            <dt>{tr("Фактический результат")}</dt>
            <dd>{entry.actual}</dd>
          </>
        )}
      </dl>
      {entry.evidenceUrl && (
        <a href={entry.evidenceUrl} target="_blank" rel="noopener noreferrer">
          {tr("Открыть подтверждение")}
        </a>
      )}
    </article>
  );
}
export function MilestoneReview({ taskId, canDecide }: { taskId: string; canDecide: boolean }) {
  const q = useInfiniteQuery({
    queryKey: ["milestone-reviews", taskId],
    initialPageParam: undefined as number | undefined,
    queryFn: ({ pageParam }) => client.milestoneReviews(taskId, pageParam),
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
  const entries = q.data?.pages.flatMap((page) => page.entries) ?? [];
  const latest = entries[0];
  const [editing, setEditing] = useState(false);
  return (
    <section className="milestone-review" aria-label={tr("Приёмка вехи")}>
      <header>
        <h3>{tr("Приёмка вехи")}</h3>
        {canDecide && q.data && !editing && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            {latest ? tr("Добавить решение") : tr("Начать приёмку")}
          </Button>
        )}
      </header>
      {q.isPending && <p role="status">{tr("Загружаем решения…")}</p>}
      {q.isError && (
        <p role="alert">
          {explain(q.error, tr("Не удалось загрузить решения"))}{" "}
          <Button variant="ghost" size="sm" onClick={() => void q.refetch()}>
            {tr("Повторить")}
          </Button>
        </p>
      )}
      {latest ? <Entry entry={latest} /> : q.data && <p>{tr("Приёмка не начата.")}</p>}
      {canDecide && editing && (
        <ReviewForm
          taskId={taskId}
          current={latest}
          refresh={() => void q.refetch()}
          close={() => setEditing(false)}
        />
      )}
      {entries.length > 1 && (
        <details>
          <summary>{tr("Предыдущие решения")}</summary>
          {entries.slice(1).map((entry) => (
            <Entry key={entry.version} entry={entry} />
          ))}
          {q.hasNextPage && (
            <Button
              variant="ghost"
              size="sm"
              disabled={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              {tr("Ещё решения")}
            </Button>
          )}
        </details>
      )}
    </section>
  );
}
function ReviewForm({
  taskId,
  current,
  refresh,
  close,
}: {
  taskId: string;
  current: MilestoneReviewEntry | undefined;
  refresh: () => void;
  close: () => void;
}) {
  const [version, setVersion] = useState(current?.version ?? 0),
    [criterion, setCriterion] = useState(current?.criterion ?? ""),
    [decision, setDecision] = useState<MilestoneReviewEntry["decision"]>(current ? "accepted" : "pending"),
    [actual, setActual] = useState(""),
    [link, setLink] = useState(""),
    [validation, setValidation] = useState("");
  const op = useCommand(
    (input: SubmitMilestoneReview) => client.submitMilestoneReview(taskId, input),
    () => {
      refresh();
      close();
    },
    refresh,
  );
  const conflict = (current?.version ?? 0) !== version;
  return (
    <form
      className="milestone-review-form"
      onSubmit={(event) => {
        event.preventDefault();
        const result = SubmitMilestoneReviewSchema.safeParse({
          commandId: crypto.randomUUID(),
          expectedVersion: version,
          payload: { decision, criterion, actual: actual.trim() || null, evidenceUrl: link.trim() || null },
        });
        if (!result.success) {
          setValidation(
            tr(
              "Укажите критерий и фактический результат для принятого решения. Ссылка должна начинаться с http:// или https://.",
            ),
          );
          return;
        }
        setValidation("");
        op.submit(result.data);
      }}
    >
      <label>
        {tr("Решение")}
        <select
          value={decision}
          disabled={op.frozen}
          onChange={(event) => setDecision(event.target.value as typeof decision)}
        >
          {Object.entries(decisions).map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("Критерий приёмки")}
        <textarea
          required
          maxLength={2000}
          value={criterion}
          disabled={op.frozen}
          onChange={(event) => setCriterion(event.target.value)}
        />
      </label>
      <label>
        {tr("Фактический результат")}
        <textarea
          required={decision !== "pending"}
          maxLength={2000}
          value={actual}
          disabled={op.frozen}
          onChange={(event) => setActual(event.target.value)}
        />
      </label>
      <label>
        {tr("Ссылка на подтверждение (необязательно)")}
        <Input
          type="url"
          maxLength={2000}
          value={link}
          disabled={op.frozen}
          onChange={(event) => setLink(event.target.value)}
        />
      </label>
      {validation && <p role="alert">{validation}</p>}
      {op.error && <p role="alert">{explain(op.error, tr("Не удалось записать решение"))}</p>}
      {conflict && (
        <p role="status">
          {tr("Появилось новое решение. Сверьте результат выше.")}{" "}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={op.frozen}
            onClick={() => setVersion(current?.version ?? 0)}
          >
            {tr("Учесть новое решение")}
          </Button>
        </p>
      )}
      <div>
        <Button type="submit" size="sm" disabled={op.isPending || (conflict && !op.frozen)}>
          {op.isPending ? tr("Сохраняем…") : op.frozen ? tr("Повторить сохранение") : tr("Записать решение")}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={op.frozen} onClick={close}>
          {tr("Отмена")}
        </Button>
      </div>
    </form>
  );
}
