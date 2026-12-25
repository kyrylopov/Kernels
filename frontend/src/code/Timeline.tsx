import { useLayoutEffect, useRef } from "react";
import { Button } from "../Button";
import { ChatMessage, type MessageActions } from "../ChatMessage";
import { lang, trb } from "../i18n";
import type { Action, Approval, Context } from "./codeApi";
import { CodeWelcome } from "./CodeComposer";
import type { CodeSession } from "./codeStore";
import { Copy, Modal } from "./controls";
import { duration, t } from "./helpers";

export function DiffView({ value }: { value: string }) {
  return (
    <div className="kc-diff">
      <div className="kc-line">
        <b>{t("Сравнение", "Diff")}</b>
        <Copy text={value} />
      </div>
      <pre>
        {value.split("\n").map((line, i) => (
          <span
            key={i}
            className={
              /^(\+\+\+|---|@@)/.test(line)
                ? "kc-hunk"
                : line.startsWith("+")
                  ? "kc-add"
                  : line.startsWith("-")
                    ? "kc-del"
                    : ""
            }
          >
            {line + "\n"}
          </span>
        ))}
      </pre>
    </div>
  );
}

function ActionCard({ action: a, times }: { action: Action; times: boolean }) {
  const state =
    a.status === "running"
      ? t("Выполняется", "Running")
      : a.status === "skipped"
        ? t("Пропущено", "Skipped")
        : a.status === "denied"
          ? t("Отклонено", "Denied")
          : a.status === "ok"
            ? t("Готово", "Done")
            : t("Ошибка", "Error");
  const target = a.args?.path || a.args?.query || a.args?.command;
  return (
    <details className="kc-action" data-status={a.status}>
      <summary>
        <span className="kc-action-title">
          {a.title || [a.tool, target].filter(Boolean).join(" · ")}
        </span>
        <small>
          {state}
          {times && a.duration != null ? " · " + duration(a.duration) : ""}
        </small>
      </summary>
      {a.args && <pre>{JSON.stringify(a.args, null, 2)}</pre>}
      {a.diff && <DiffView value={a.diff} />}
      {a.result && <pre>{a.result}</pre>}
    </details>
  );
}

export function ContextMeter({
  value: c,
  showTip,
  hideTip,
}: {
  value?: Context;
  showTip: (button: HTMLElement) => void;
  hideTip: () => void;
}) {
  const format = new Intl.NumberFormat(lang === "en" ? "en-US" : "ru-RU", {
    maximumFractionDigits: 1,
  }).format;
  let pct = 0;
  let label = t("Контекст", "Context");
  let detail = t(
    "Данные появятся после ответа модели.",
    "Usage will appear after the model responds.",
  );
  if (c?.used != null && Number.isFinite(c.used) && c.used > 0) {
    const { used, context_limit: limit, exact } = c;
    detail = t("Токены ", "Tokens ") + format(used);
    if (Number.isFinite(limit) && limit > 0) {
      pct = Math.min(100, (100 * used) / limit);
      label += " · " + (exact ? "" : "≈") + format(pct) + "%";
      detail +=
        " / " +
        format(limit) +
        " · " +
        t("Осталось ", "Remaining ") +
        format(Math.max(0, limit - used));
    } else {
      detail += t(" · Лимит неизвестен", " · Unknown limit");
    }
    detail += exact
      ? t(
          ". Точное значение по последнему ответу Ollama.",
          ". Exact count from the last Ollama response.",
        )
      : t(
          ". Приблизительное значение. Ollama вернула не все счётчики.",
          ". Approximate count. Ollama returned incomplete counters.",
        );
  }
  const stroke =
    pct >= 90
      ? "var(--danger)"
      : pct >= 75
        ? "var(--tone-e2aa5e, #e2aa5e)"
        : "var(--accent2)";
  return (
    <Button
      className="sb-toggle"
      id="codeContextMeter"
      data-tip={label}
      data-tip-sub={detail}
      data-tip-always
      data-tip-pos="bottom"
      aria-label={label + " · " + detail}
      onClick={(event) => showTip(event.currentTarget)}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible"))
          showTip(event.currentTarget);
      }}
      onBlur={hideTip}
    >
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" opacity={pct ? 0.35 : 1} />
        <circle
          id="codeContextRing"
          cx="12"
          cy="12"
          r="9"
          transform="rotate(-90 12 12)"
          pathLength="100"
          strokeDasharray="100 100"
          strokeDashoffset={100 - pct}
          stroke={stroke}
          opacity={pct ? 1 : 0}
        />
      </svg>
    </Button>
  );
}

export function TaskTimeline({
  s,
  messageActions,
}: {
  s: CodeSession;
  messageActions: Pick<MessageActions, "copy" | "speak" | "view">;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const entries = s.task?.messages || [];
  const run = s.run?.task === s.task ? s.run : null;
  const times = s.settings.ui?.timings !== false;
  useLayoutEffect(() => {
    follow.current = true;
  }, [s.owner]);
  useLayoutEffect(() => {
    const box = scroll.current;
    if (box && follow.current)
      box.scrollTop = entries.length || run ? box.scrollHeight : 0;
  }, [s.owner, entries.length, run?.stage, entries.at(-1)?.action?.status]);
  return (
    <div
      className="chat-scroll kc-timeline"
      id="codeMessages"
      ref={scroll}
      onScroll={(e) => {
        const box = e.currentTarget;
        follow.current =
          box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      }}
    >
      {!entries.length && !run ? (
        <CodeWelcome s={s} />
      ) : (
        <div className="messages">
          {entries.map((m, i) => {
            const key = m.action?.id || m.id || i;
            if (m.action)
              return <ActionCard key={key} action={m.action} times={times} />;
            if (m.role === "status" || m.role === "action")
              return (
                <div key={key} className="answer-info kc-status">
                  <span>{trb(m.text)}</span>
                  {times && m.duration != null && (
                    <span>
                      {t("Работа ", "Active ") + duration(m.duration)}
                    </span>
                  )}
                  {times && !!m.approval && (
                    <span>
                      {t("Ожидание решения ", "Approval wait ") +
                        duration(m.approval)}
                    </span>
                  )}
                </div>
              );
            return (
              <ChatMessage
                key={key}
                className={m.role === "user" ? "kc-user" : "kc-answer"}
                message={{ ...m, role: m.role, content: m.text }}
                index={i}
                language={lang}
                actions={messageActions}
              />
            );
          })}
          {run && (
            <div role="status">
              <ChatMessage
                message={{ role: "assistant", content: "" }}
                index={entries.length}
                language={lang}
                stage={
                  run.stopping
                    ? t("Остановка…", "Stopping…")
                    : trb(run.stage) || t("Думаю…", "Thinking…")
                }
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ApprovalDialog({
  s,
  request: r,
}: {
  s: CodeSession;
  request: Approval;
}) {
  const seconds = Math.max(0, Math.ceil(r.expires_at - Date.now() / 1000));
  const project = s.projects.find((p) => p.id === r.project_id);
  const task =
    s.run?.id === r.run_id
      ? s.run.task
      : s.task?.id === r.task_id
        ? s.task
        : null;
  const deny = () => void s.decide(r, false);
  return (
    <Modal title={t("Подтверждение действия", "Confirm action")} dismiss={deny}>
      <strong>{r.title}</strong>
      <p>
        {project?.path || r.project_id}
        {task && " · " + task.title}
      </p>
      <div className="kc-request">
        <small>{r.kind}</small>
        <pre>{r.details}</pre>
        {r.payload && Object.keys(r.payload).length > 0 && (
          <details>
            <summary>{t("Параметры", "Parameters")}</summary>
            <pre>{JSON.stringify(r.payload, null, 2)}</pre>
          </details>
        )}
      </div>
      <p>
        {t("Отказ через ", "Denied in ")}
        {seconds}
        {t(" с", " s")}
      </p>
      <div className="modal-actions">
        <Button className="set-button" data-first id="codeDeny" onClick={deny}>
          {t("Отклонить", "Deny")}
        </Button>
        <Button
          className="set-button danger"
          id="codeApprove"
          disabled={!seconds || !project}
          onClick={() => s.decide(r, true)}
        >
          {t("Разрешить один раз", "Allow once")}
        </Button>
      </div>
    </Modal>
  );
}
