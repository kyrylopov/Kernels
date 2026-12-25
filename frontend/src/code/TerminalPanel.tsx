import { useLayoutEffect, useRef } from "react";
import { Button } from "../Button";
import type { CodeSession } from "./codeStore";
import { Copy, Splitter, Tool, usePanelSize } from "./controls";
import { duration, t } from "./helpers";

export function TerminalPanel({ s }: { s: CodeSession }) {
  const { ref, size: height, splitter } = usePanelSize("y", "TerminalH", 205, 140);
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    if (log.current && follow.current)
      log.current.scrollTop = log.current.scrollHeight;
  });
  const disabled = s.blocked || !s.project || s.project.missing || s.offline;
  return (
    <section ref={ref} className="kc-terminal" style={{ height }} id="codeTerminal">
      <Splitter
        {...splitter}
        label={t("Высота терминала", "Terminal height")}
      />
      <div className="kc-line">
        <strong>PowerShell</strong>
        <small title={s.project?.path}>{s.project?.path}</small>
        <Tool
          icon="trash"
          label={t("Очистить вывод", "Clear output")}
          onClick={() => s.clearTerminal()}
        />
        <Tool
          icon="close"
          label={t("Скрыть терминал", "Hide terminal")}
          onClick={() => s.showTerminal(false)}
        />
      </div>
      <div
        className="kc-log"
        id="codeTerminalLog"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 44;
        }}
      >
        {s.log.map((c) => (
          <div key={c.id}>
            <div className="kc-line">
              <code>{"> " + c.command}</code>
              <Copy text={c.command} />
              {!c.done && (
                <Tool
                  icon="stop"
                  label={t("Остановить команду", "Stop command")}
                  onClick={() => s.stopCommand(c.id)}
                />
              )}
            </div>
            {c.lines.map((l, i) => (
              <div className={l.stream === "stderr" ? "kc-neg" : ""} key={i}>
                {l.text}
                {l.count > 1 && " ×" + l.count}
              </div>
            ))}
            {c.done && (
              <small
                className={
                  c.done.code === 0 &&
                  !c.done.read_error &&
                  !c.done.timed_out &&
                  !c.done.cancelled
                    ? "kc-pos"
                    : "kc-neg"
                }
              >
                {c.done.read_error
                  ? t(
                      "Не удалось получить полный результат",
                      "Command result incomplete",
                    )
                  : c.done.timed_out
                    ? t("Превышено время", "Timed out")
                    : c.done.cancelled
                      ? t("Остановлено", "Stopped")
                      : t("Код выхода ", "Exit code ") + (c.done.code ?? "—")}
                {c.done.duration != null && " · " + duration(c.done.duration)}
              </small>
            )}
          </div>
        ))}
      </div>
      <form
        className="kc-line"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled) void s.execute();
        }}
      >
        <input
          id="codeTerminalCommand"
          className="modal-input"
          aria-label={t("Команда в папке проекта", "Command in project folder")}
          autoComplete="off"
          disabled={disabled}
          placeholder={
            s.offline
              ? t("Терминал отключён", "Terminal disabled")
              : t("Команда в папке проекта", "Command in project folder")
          }
          value={s.command}
          onChange={(e) => s.setCommand(e.target.value)}
        />
        <Button
          id="codeTerminalRun"
          className="set-button primary"
          type="submit"
          disabled={disabled || !s.command.trim()}
        >
          {t("Выполнить", "Run")}
        </Button>
      </form>
    </section>
  );
}
