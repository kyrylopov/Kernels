import { Button } from "./Button";
import { tr } from "./i18n";

export const sidebarLinks = [
  ["models", "Модели", "▦"],
  ["history", "История", "◷"],
  ["settings", "Настройки", "⚙"],
] as const;

export function PanelToggle({
  side,
  ...props
}: React.ComponentProps<typeof Button> & { side: "left" | "right" }) {
  return (
    <Button
      className="sb-toggle"
      data-panel-side={side}
      data-tip-always
      {...props}
    >
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <use href="#panel-left" />
        <path className="panel-collapse" d="m16 15-3-3 3-3" />
        <path className="panel-expand" d="m14 9 3 3-3 3" />
      </svg>
    </Button>
  );
}

export function SidebarPrimaryAction({
  label,
  ...props
}: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Button
      className="new-chat sidebar-action"
      aria-label={label}
      data-tip={label}
      {...props}
    >
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 12h14M12 5v14" />
      </svg>
      <span className="label">{label}</span>
    </Button>
  );
}

export function SidebarListButton(props: React.ComponentProps<typeof Button>) {
  return (
    <Button
      className="chats-btn sidebar-action"
      type="button"
      aria-haspopup="menu"
      aria-expanded="false"
      {...props}
    />
  );
}

const SIDEBAR_NAV_ICONS: Record<string, string> = {
  models:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/></svg>',
  history:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
  settings:
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>',
};

export function SidebarNavigation() {
  return (
    <nav className="sidebar-nav" aria-label={tr("Меню")}>
      {sidebarLinks.map(([view, label]) => (
        <Button
          key={view}
          className="nav-item"
          data-view={view}
          aria-label={tr(label)}
          data-tip={tr(label)}
        >
          <span
            className="nav-item-icon"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: SIDEBAR_NAV_ICONS[view] }}
          />
          <span className="nav-item-label">{tr(label)}</span>
        </Button>
      ))}
      <Button
        className="nav-item nav-more"
        aria-label={tr("Меню")}
        aria-haspopup="menu"
        aria-expanded="false"
        data-tip={tr("Меню")}
      >
        <span aria-hidden="true">•••</span>
      </Button>
    </nav>
  );
}

export function Sidebar() {
  return (
    <>
      <aside className="sidebar" id="sidebar">
        <div className="sidebar-upper">
          <div className="sidebar-top">
            <div className="brand">
              <svg className="brand-mark" aria-hidden="true">
                <use href="#kernel-logo" />
              </svg>
              <div className="brand-text">
                <b>
                  Kernel AI{" "}
                  <span className="dev-badge" id="devBadge" hidden>
                    DEV
                  </span>
                </b>
              </div>
            </div>
            <PanelToggle
              side="left"
              id="sidebarToggle"
              aria-label="Свернуть панель"
              aria-expanded="true"
              data-tip="Свернуть панель"
            />
          </div>
          <SidebarPrimaryAction id="newChat" label="Новый чат" />
          <SidebarListButton
            id="chatsButton"
            aria-label="Ваши чаты"
            data-tip="Чаты"
          >
            <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </SidebarListButton>
          <div className="sidebar-chats">
            <div className="sidebar-chats-heading">
              <span>ВАШИ ЧАТЫ</span>
            </div>
            <div className="sidebar-chat-list" id="sidebarChatList">
              <div className="sidebar-empty">Здесь появятся ваши разговоры</div>
            </div>
          </div>
          <div id="codeSidebarSlot" data-no-i18n="" />
        </div>
        <div className="sidebar-lower">
          <div className="side-section" id="monitorSection" hidden>
            <div className="metric-card" data-tip="Загрузка процессора">
              <div>
                <span>ЦП</span>
                <b id="metricCpu">—</b>
              </div>
              <div className="meter">
                <i id="barCpu"></i>
              </div>
            </div>
            <div className="metric-card" data-tip="Загрузка видеокарты">
              <div>
                <span>ГП</span>
                <b id="metricGpu">—</b>
              </div>
              <div className="meter">
                <i id="barGpu"></i>
              </div>
            </div>
            <div className="metric-card" data-tip="Загрузка памяти">
              <div>
                <span>ОЗУ</span>
                <b id="metricRam">—</b>
              </div>
              <div className="meter">
                <i id="barRam"></i>
              </div>
            </div>
          </div>
          <div className="sidebar-bottom">
            <div className="connection" id="connectionRow" data-tip="">
              <i id="connectionDot"></i>
              <span id="connectionText">Подключение к Ollama…</span>
            </div>
            <SidebarNavigation />
          </div>
        </div>
        <div
          className="sidebar-resizer"
          id="sidebarResizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Изменить ширину панели (двойной клик — сбросить)"
          tabIndex={0}
        ></div>
      </aside>
    </>
  );
}
