import { tr } from "@polka/ui/locale";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowLeft, Check, CheckCheck, GripHorizontal, RotateCcw, Undo2 } from "lucide-react";

const tones = ["sand", "clay", "sage"] as const;
type Drag = { pointer: number; x: number; y: number; moved: boolean };

export function LoginDemo() {
  const tasks = [
    {
      key: "PLK-14",
      get title() {
        return tr("Проверить цветопробу");
      },
      get note() {
        return tr("Каталог осенней коллекции");
      },
      items: [tr("Сверить оттенки"), tr("Утвердить обложку")],
      checked: [true, false],
    },
    {
      key: "PLK-15",
      get title() {
        return tr("Собрать финальный макет");
      },
      get note() {
        return tr("Каталог осенней коллекции");
      },
      items: [tr("Проверить развороты"), tr("Собрать файл для печати")],
      checked: [false, false],
    },
    {
      key: "PLK-16",
      get title() {
        return tr("Передать тираж в печать");
      },
      get note() {
        return tr("Каталог осенней коллекции");
      },
      items: [tr("Согласовать бумагу"), tr("Отправить макет")],
      checked: [true, false],
    },
  ];
  const stages = [tr("В планах"), tr("В работе"), tr("Готово")] as const;

  const [filed, setFiled] = useState<number[]>([]);
  const [checks, setChecks] = useState(() => tasks.map((task) => [...task.checked]));
  const [flipped, setFlipped] = useState(false);
  const [target, setTarget] = useState<number>();
  const [sending, setSending] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const card = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const bins = useRef<(HTMLButtonElement | null)[]>([]);
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);
  const pending = useRef<Animation | null>(null);
  const index = filed.length;
  const task = tasks[index];

  useEffect(() => () => pending.current?.cancel(), []);

  function binAt(x: number, y: number) {
    const match = bins.current.findIndex((bin) => {
      const bounds = bin?.getBoundingClientRect();
      return (
        bounds && x >= bounds.left && x <= bounds.right && y >= bounds.top - 10 && y <= bounds.bottom + 10
      );
    });
    return match < 0 ? undefined : match;
  }

  function place(stage: number) {
    const paper = card.current;
    const bin = bins.current[stage];
    if (!task || !paper || !bin || pending.current) return;
    const complete = () => {
      pending.current = null;
      paper.style.removeProperty("transform");
      delete paper.dataset.dragging;
      setSending(false);
      setTarget(undefined);
      setFlipped(false);
      setFiled((current) => [...current, stage]);
      setAnnouncement(tr("«{0}» — {1}.", task.title, stages[stage]));
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      complete();
      return;
    }
    const start = getComputedStyle(paper).transform;
    const bounds = paper.parentElement!.getBoundingClientRect();
    const slot = bin.getBoundingClientRect();
    const dx = slot.left + slot.width / 2 - bounds.left - bounds.width / 2;
    const dy = slot.top + slot.height * 0.55 - bounds.top - bounds.height / 2;
    setTarget(stage);
    setSending(true);
    const flight = paper.animate(
      [
        { transform: start, opacity: 1 },
        {
          transform: `translate(${dx * 0.88}px, ${dy * 0.68}px) rotate(${(stage - 1) * 10}deg) scale(.66)`,
          opacity: 1,
          offset: 0.64,
        },
        {
          transform: `translate(${dx}px, ${dy}px) rotate(${(stage - 1) * 6}deg) scale(.24, .13)`,
          opacity: 0,
        },
      ],
      { duration: 420, easing: "cubic-bezier(.38,.08,.48,1)", fill: "forwards" },
    );
    pending.current = flight;
    flight.onfinish = complete;
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (sending || !event.isPrimary || event.button !== 0) return;
    ignoreClick.current = false;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const held = drag.current;
    const paper = card.current;
    if (!held || !paper || held.pointer !== event.pointerId) return;
    const x = event.clientX - held.x;
    const y = event.clientY - held.y;
    if (!held.moved && Math.hypot(x, y) < 6) return;
    held.moved = true;
    paper.dataset.dragging = "true";
    paper.style.transform = `translate(${x}px, ${y - 4}px) rotate(${Math.max(-12, Math.min(12, x * 0.06 - 2))}deg) scale(1.035)`;
    setTarget(binAt(event.clientX, event.clientY));
  }
  function cancelDrag() {
    if (drag.current?.moved) ignoreClick.current = true;
    drag.current = null;
    if (card.current) {
      delete card.current.dataset.dragging;
      card.current.style.removeProperty("transform");
    }
    setTarget(undefined);
  }
  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const held = drag.current;
    if (!held || held.pointer !== event.pointerId) return;
    const destination = binAt(event.clientX, event.clientY);
    if (!held.moved || destination === undefined) {
      cancelDrag();
      return;
    }
    ignoreClick.current = true;
    drag.current = null;
    place(destination);
  }
  function turn(next: boolean) {
    setFlipped(next);
    requestAnimationFrame(() => (next ? back : grip).current?.focus({ preventScroll: true }));
  }
  function undo() {
    setFiled((current) => current.slice(0, -1));
    setFlipped(false);
    setAnnouncement(tr("Последняя карточка возвращена на стол."));
  }
  const numberDone = checks[index]?.filter(Boolean).length ?? 0;

  return (
    <section
      className="login-demo"
      aria-labelledby="filing-title"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          cancelDrag();
          if (flipped) turn(false);
        }
      }}
    >
      <div className="login-desk">
        <header className="filing-heading">
          <span id="filing-title">{tr("Картотека проекта")}</span>
          <span>{tr("{0} из {1} разложено", index, tasks.length)}</span>
        </header>
        <div className="filing-position">
          {task ? (
            <>
              {index < tasks.length - 1 && <div className="filing-under" aria-hidden="true" />}
              <div className="filing-handle" ref={card} key={task.key}>
                <div className="filing-page" data-flipped={flipped}>
                  <button
                    className="filing-face filing-front"
                    ref={grip}
                    type="button"
                    aria-label={tr("Открыть чек-лист задачи «{0}»", task.title)}
                    inert={flipped}
                    onPointerDown={startDrag}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={cancelDrag}
                    onLostPointerCapture={() => {
                      if (drag.current) cancelDrag();
                    }}
                    onClick={(e) => {
                      if (ignoreClick.current && e.detail > 0) {
                        ignoreClick.current = false;
                        return;
                      }
                      if (!sending) turn(true);
                    }}
                  >
                    <span className="filing-meta">
                      <span>{task.key}</span>
                      <GripHorizontal size={20} aria-hidden="true" />
                    </span>
                    <span className="filing-card-title">{task.title}</span>
                    <span className="filing-card-note">{task.note}</span>
                    <span className="filing-card-bottom">
                      <span>
                        <CheckCheck size={15} aria-hidden="true" />
                        {numberDone}/{task.items.length}
                      </span>
                      <span>{tr("Чек-лист ↗")}</span>
                    </span>
                  </button>
                  <div
                    className="filing-face filing-back"
                    inert={!flipped}
                    aria-label={tr("Чек-лист задачи «{0}»", task.title)}
                  >
                    <button type="button" className="filing-return" ref={back} onClick={() => turn(false)}>
                      <ArrowLeft size={15} aria-hidden="true" /> {tr("К карточке")}
                    </button>
                    <strong>{tr("Чек-лист")}</strong>
                    {task.items.map((item, i) => (
                      <label key={item}>
                        <input
                          type="checkbox"
                          checked={checks[index]![i]}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setChecks((current) =>
                              current.map((row, position) =>
                                position !== index ? row : row.map((value, k) => (k === i ? checked : value)),
                              ),
                            );
                          }}
                        />
                        {item}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="filing-finished">
              <Check size={23} aria-hidden="true" />
              <strong>{tr("Всё разложено.")}</strong>
              <button
                type="button"
                onClick={() => {
                  setFiled([]);
                  setChecks(tasks.map((t) => [...t.checked]));
                  setAnnouncement(tr("Карточки снова на столе."));
                }}
              >
                <RotateCcw size={15} aria-hidden="true" /> {tr("Ещё раз")}
              </button>
            </div>
          )}
        </div>
        <div className="filing-bins" role="group" aria-label={tr("Перенести карточку в этап")}>
          {stages.map((stage, i) => {
            const count = filed.filter((stageIndex) => stageIndex === i).length;
            return (
              <button
                key={stage}
                ref={(button) => {
                  bins.current[i] = button;
                }}
                type="button"
                className={`filing-bin filing-${tones[i]}`}
                data-target={target === i}
                aria-label={
                  task
                    ? tr("Перенести задачу «{0}» в этап «{1}»", task.title, stage)
                    : tr("{0}, карточек: {1}", stage, count)
                }
                aria-disabled={!task || sending}
                onClick={() => {
                  if (!sending) place(i);
                }}
              >
                <span className="filing-bin-tab" aria-hidden="true" />
                <span className="filing-bin-label">{stage}</span>
                <span className="filing-bin-count">{count}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="filing-caption">
        <span>{tr("Потяните карточку к папке или нажмите на папку.")}</span>
        {filed.length > 0 && (
          <button type="button" disabled={sending} onClick={undo}>
            <Undo2 size={14} aria-hidden="true" /> {tr("Вернуть")}
          </button>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </section>
  );
}
