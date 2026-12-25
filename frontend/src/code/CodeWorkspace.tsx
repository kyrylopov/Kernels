import { createPortal } from "react-dom";
import {
  useLayoutEffect,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../Button";
import { CodeSession } from "./codeStore";
import "./code.css";
import { CodeComposer } from "./CodeComposer";
import { PanelToggle } from "../Sidebar";
import { ProjectSidebar, type CodeSidebarActions } from "./ProjectSidebar";
import { ProjectPanel } from "./ProjectPanel";
import { ApprovalDialog, ContextMeter, TaskTimeline } from "./Timeline";
import { TerminalPanel } from "./TerminalPanel";
import { Tool } from "./controls";
import { readPref, savePref, t } from "./helpers";

type Tab = "files" | "changes";
export type CodeUI = {
  sidebar: CodeSidebarActions;
  sidebarSlot: HTMLElement;
  title: HTMLElement;
  messageActions: React.ComponentProps<typeof TaskTimeline>["messageActions"];
  openAttachmentMenu: React.ComponentProps<
    typeof CodeComposer
  >["openAttachmentMenu"];
  openChoices: React.ComponentProps<typeof CodeComposer>["openChoices"];
  openModels: () => void;
  openSummary: (
    anchor: HTMLElement,
    current: Tab,
    select: (tab: Tab) => void,
  ) => void;
  showTip: (anchor: HTMLElement) => void;
  hideTip: () => void;
};
type Props = { active: boolean; foreground: boolean; language?: string; ui: CodeUI };
export function CodeWorkspace({ active, foreground, language, ui }: Props) {
  const [s] = useState(() => new CodeSession());
  const [drag, setDrag] = useState(false);
  const [panel, setPanel] = useState<Tab>("files");
  const [panelOpen, setPanelOpen] = useState<boolean | undefined>(() =>
    readPref("RightOpen", 1) ? undefined : false,
  );
  useSyncExternalStore(s.subscribe, s.snapshot);
  useLayoutEffect(() => {
    if (foreground) {
      ui.title.textContent =
        s.project?.name || t("Проект не выбран", "No project selected");
    }
  }, [ui, foreground, language, s.project?.name]);
  useEffect(() => s.listen(), [s]);
  // Common pages keep the project sidebar mounted. Only the visible task can
  // present a request for permission or accept a decision.
  useLayoutEffect(() => {
    s.active = foreground;
    if (foreground) void s.open().catch(s.report);
    else {
      setDrag(false);
      s.denyAll();
    }
  }, [foreground, s]);
  useEffect(() => {
    function retryAfterGuard() {
      if (foreground && !s.ready) void s.open().catch(s.report);
    }
    window.addEventListener("code-window-ready", retryAfterGuard);
    return () =>
      window.removeEventListener("code-window-ready", retryAfterGuard);
  }, [foreground, s]);
  const { busy, dirty, pendingApproval } = s.activity;
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("code-activity", {
        detail: { busy, dirty, pendingApproval },
      }),
    );
  }, [busy, dirty, pendingApproval]);
  if (!active) return null;
  const visible = panelOpen ?? !!s.project;
  const showPanel = (open: boolean) => {
    savePref("RightOpen", Number(open));
    setPanelOpen(open);
  };
  const panelLabel = visible
    ? t("Свернуть правую панель", "Collapse right panel")
    : t("Развернуть правую панель", "Expand right panel");
  const summaryLabel = t("Сводка", "Summary");
  const terminalLabel = t("Терминал", "Terminal");
  function acceptsDrop(target: EventTarget | null) {
    // React events from the sidebar and menu portals also reach this section.
    return (
      foreground &&
      s.ready &&
      !s.blocked &&
      !s.project?.missing &&
      target instanceof Element &&
      !!target.closest(".kc-timeline, .kc-composer-area")
    );
  }
  return (
    <section
      id="codeWorkspace"
      className="kc-app"
      data-no-i18n=""
      aria-label="Kernel Code"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(acceptsDrop(e.target) && e.dataTransfer.types.includes("Files"));
      }}
      onDragLeave={(e) => {
        if (!acceptsDrop(e.relatedTarget)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (acceptsDrop(e.target) && e.dataTransfer.files.length)
          void s.attach(Array.from(e.dataTransfer.files));
      }}
    >
      {createPortal(<ProjectSidebar s={s} {...ui.sidebar} />, ui.sidebarSlot)}
      {foreground &&
        (() => {
          const slot = document.getElementById("codeContextSlot");
          return slot
            ? createPortal(
                <ContextMeter
                  value={s.context}
                  showTip={ui.showTip}
                  hideTip={ui.hideTip}
                />,
                slot,
              )
            : null;
        })()}
      <div className="kc-body">
        <div className="kc-tools" role="group" aria-label="Kernel Code">
          <Button
            className="sb-toggle"
            id="codeSummary"
            aria-label={summaryLabel}
            data-tip={summaryLabel}
            data-tip-pos="bottom"
            data-tip-always
            aria-haspopup="menu"
            aria-expanded="false"
            onClick={(event) =>
              ui.openSummary(event.currentTarget, panel, (tab) => {
                setPanel(tab);
                showPanel(true);
              })
            }
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <use href="#layers" />
            </svg>
          </Button>
          <Button
            className="sb-toggle"
            id="codeToggleTerminal"
            aria-label={terminalLabel}
            data-tip={terminalLabel}
            data-tip-pos="bottom"
            data-tip-always
            aria-pressed={s.terminal}
            onClick={() => s.showTerminal(!s.terminal)}
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m4 5 7 7-7 7M13 19h7" />
            </svg>
          </Button>
          <PanelToggle
            side="right"
            id="codeToggleRight"
            aria-label={panelLabel}
            data-tip={panelLabel}
            data-tip-pos="bottom"
            aria-expanded={visible}
            onClick={() => showPanel(!visible)}
          />
        </div>
        <div className="kc-main">
          {s.error && (
            <div className="kc-warning" role="alert">
              <span>{s.error}</span>
              {!s.ready && (
                <Button
                  className="set-button"
                  disabled={s.locked}
                  onClick={() => s.open()}
                >
                  {t("Повторить", "Retry")}
                </Button>
              )}
              <Tool
                label={t("Закрыть", "Close")}
                icon="close"
                onClick={() => s.report("")}
              />
            </div>
          )}
          {s.run && s.run.task !== s.task && (
            <div className="kc-line kc-banner" role="status">
              <i className="kc-dot" />
              <small>
                {s.run.project.name} · {s.run.task.title}
              </small>
              <Tool
                icon="stop"
                label={t("Остановить агента", "Stop agent")}
                onClick={() => s.stop()}
              />
            </div>
          )}
          {s.ready ? (
            <>
              <TaskTimeline s={s} messageActions={ui.messageActions} />
              <CodeComposer
                key={s.owner}
                s={s}
                drag={drag}
                foreground={foreground}
                openAttachmentMenu={ui.openAttachmentMenu}
                openChoices={ui.openChoices}
                openModels={ui.openModels}
                openImageViewer={ui.messageActions.view}
              />
              {s.terminal && <TerminalPanel key={s.project?.id} s={s} />}
            </>
          ) : (
            s.locked && (
              <div className="kc-running" role="status">
                {t("Загрузка…", "Loading…")}
              </div>
            )
          )}
        </div>
      </div>
      {s.ready && (
        <ProjectPanel s={s} open={visible} changes={panel === "changes"} />
      )}
      {foreground && s.approvals[0] && (
        <ApprovalDialog
          key={s.approvals[0].request_id}
          s={s}
          request={s.approvals[0]}
        />
      )}
    </section>
  );
}
