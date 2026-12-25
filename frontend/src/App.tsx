import type { InputActions } from "./ChatInput";
import { Button } from "./Button";
import { KERNEL_LOGO } from "./logo";
import { Sidebar } from "./Sidebar";
import { Chat } from "./Chat";
import { Installer } from "./Installer";
import { Settings } from "./Settings";
import { ChatOptions } from "./ChatOptions";

export function WorkspaceIcon({ code }: { code: boolean }) {
  return (
    <span className="mode-switch-icon" aria-hidden="true">
      <svg className="ico" viewBox="0 0 24 24">
        <use href={code ? "#mode-code" : "#mode-chat"} />
      </svg>
    </span>
  );
}

export function App({ input }: { input: InputActions }) {
  return (
    <>
      <svg
        width="0"
        height="0"
        style={{ position: "absolute" }}
        aria-hidden="true"
        focusable="false"
      >
        <symbol id="trash" viewBox="0 0 24 24">
          <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" />
        </symbol>
        <symbol id="mode-chat" viewBox="0 0 24 24">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </symbol>
        <symbol id="mode-code" viewBox="0 0 24 24">
          <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />
        </symbol>
        <symbol id="kernel-logo" viewBox="0 0 192 192">
          <image href={KERNEL_LOGO} width="192" height="192" />
        </symbol>
        <symbol id="palette" viewBox="0 0 24 24">
          <path
            d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"
            xmlns="http://www.w3.org/2000/svg"
          />
          <circle
            cx="13.5"
            cy="6.5"
            r=".5"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
          />
          <circle
            cx="17.5"
            cy="10.5"
            r=".5"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
          />
          <circle
            cx="6.5"
            cy="12.5"
            r=".5"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
          />
          <circle
            cx="8.5"
            cy="7.5"
            r=".5"
            fill="currentColor"
            xmlns="http://www.w3.org/2000/svg"
          />
        </symbol>
        <symbol id="image" viewBox="0 0 24 24">
          <rect
            width="18"
            height="18"
            x="3"
            y="3"
            rx="2"
            ry="2"
            xmlns="http://www.w3.org/2000/svg"
          />
          <circle cx="9" cy="9" r="2" xmlns="http://www.w3.org/2000/svg" />
          <path
            d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"
            xmlns="http://www.w3.org/2000/svg"
          />
        </symbol>
        <symbol id="layers" viewBox="0 0 24 24">
          <path
            d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path
            d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path
            d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"
            xmlns="http://www.w3.org/2000/svg"
          />
        </symbol>
        <symbol id="panel-left" viewBox="0 0 24 24">
          <rect
            width="18"
            height="18"
            x="3"
            y="3"
            rx="2"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path d="M9 3v18" xmlns="http://www.w3.org/2000/svg" />
        </symbol>
        <symbol id="panel-top" viewBox="0 0 24 24">
          <rect
            width="18"
            height="18"
            x="3"
            y="3"
            rx="2"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path d="M3 9h18" xmlns="http://www.w3.org/2000/svg" />
        </symbol>
        <symbol id="messages-square" viewBox="0 0 24 24">
          <path
            d="M16 10a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 14.286V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path
            d="M20 9a2 2 0 0 1 2 2v10.286a.71.71 0 0 1-1.212.502l-2.202-2.202A2 2 0 0 0 17.172 19H10a2 2 0 0 1-2-2v-1"
            xmlns="http://www.w3.org/2000/svg"
          />
        </symbol>
        <symbol id="sliders-horizontal" viewBox="0 0 24 24">
          <path d="M10 5H3" xmlns="http://www.w3.org/2000/svg" />
          <path d="M12 19H3" xmlns="http://www.w3.org/2000/svg" />
          <path d="M14 3v4" xmlns="http://www.w3.org/2000/svg" />
          <path d="M16 17v4" xmlns="http://www.w3.org/2000/svg" />
          <path d="M21 12h-9" xmlns="http://www.w3.org/2000/svg" />
          <path d="M21 19h-5" xmlns="http://www.w3.org/2000/svg" />
          <path d="M21 5h-7" xmlns="http://www.w3.org/2000/svg" />
          <path d="M8 10v4" xmlns="http://www.w3.org/2000/svg" />
          <path d="M8 12H3" xmlns="http://www.w3.org/2000/svg" />
        </symbol>
        <symbol id="panels-top-left" viewBox="0 0 24 24">
          <rect
            width="18"
            height="18"
            x="3"
            y="3"
            rx="2"
            xmlns="http://www.w3.org/2000/svg"
          />
          <path d="M3 9h18" xmlns="http://www.w3.org/2000/svg" />
          <path d="M9 21V9" xmlns="http://www.w3.org/2000/svg" />
        </symbol>
      </svg>
      <div className="app-shell">
        <Sidebar />

        <main className="main">
          <header className="topbar">
            <div
              className="header-drag-space pywebview-drag-region"
              aria-hidden="true"
            ></div>
            <Button
              id="modeSwitch"
              className="mode-switch"
              aria-haspopup="menu"
              aria-expanded="false"
              data-tip="Сменить режим"
              data-tip-always
              data-tip-pos="bottom"
            >
              <WorkspaceIcon code={false} />
              <span id="modeSwitchLabel">Kernel AI</span>
              <svg className="ico mode-chevron" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </Button>
            <div className="crumb pywebview-drag-region" id="windowDragRegion">
              <span id="pageTitle">Чат</span>
            </div>
            <div className="task-slot" id="taskSlot" hidden>
              <div className="task-card" role="status" aria-live="polite">
                <div className="task-head">
                  <span className="task-title" id="taskTitle"></span>
                  <span className="task-meta" id="taskMeta"></span>
                  <Button
                    className="task-details-toggle"
                    id="taskDetailsToggle"
                    type="button"
                    aria-controls="taskDetails"
                    aria-expanded="false"
                    hidden
                  ></Button>
                </div>
                <div className="task-bar">
                  <i id="taskFill"></i>
                </div>
                <div className="task-detail" id="taskDetail" hidden></div>
                <div className="task-details" id="taskDetails">
                  <div className="task-details-clip">
                    <div
                      className="task-details-body"
                      id="taskDetailsBody"
                    ></div>
                  </div>
                </div>
              </div>
              <Button
                type="button"
                className="task-cancel"
                id="taskCancel"
                hidden
              ></Button>
            </div>
            <div className="top-actions">
              <span id="codeContextSlot" />
              <Button
                className="sb-toggle chat-context-meter"
                id="chatContextMeter"
                data-tip="Контекст"
                data-tip-always
                data-tip-pos="bottom"
                aria-label="Контекст"
                hidden
              >
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" opacity="0.35" />
                  <circle
                    id="chatContextRing"
                    cx="12"
                    cy="12"
                    r="9"
                    transform="rotate(-90 12 12)"
                    pathLength="100"
                    strokeDasharray="100 100"
                    strokeDashoffset="100"
                    stroke="var(--accent2)"
                    opacity="0"
                  />
                </svg>
                <span className="chat-context-label" id="chatContextLabel"></span>
              </Button>
            </div>
            <div className="window-controls">
              <Button
                className="window-control"
                id="windowMinimize"
                data-tip="Свернуть"
                data-tip-always
                data-tip-pos="bottom"
                aria-label="Свернуть"
              >
                &#8212;
              </Button>
              <Button
                className="window-control maximize-control"
                id="windowMaximize"
                data-tip="Развернуть"
                data-tip-always
                data-tip-pos="bottom"
                aria-label="Развернуть"
              >
                &#9633;
              </Button>
              <Button
                className="window-control window-close"
                id="windowClose"
                data-tip="Закрыть"
                data-tip-always
                data-tip-pos="bottom"
                aria-label="Закрыть"
              >
                &#10005;
              </Button>
            </div>
          </header>

          <Chat input={input} />
          <div id="codeRoot" hidden />

          <Installer />

          <section className="view" id="view-history" />

          <Settings />
        </main>
      </div>

      <ChatOptions />
      {(["n", "s", "w", "e", "nw", "ne", "sw", "se"] as const).map((edge) => (
        <div
          key={edge}
          className={`win-resize win-resize-${edge}`}
          data-resize={edge}
          aria-hidden="true"
        />
      ))}
    </>
  );
}
