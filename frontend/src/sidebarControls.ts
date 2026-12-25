import { required } from "./dom";
import type { Chat, Settings } from "./chatApi";
import type { Floating, MenuOptions } from "./uiTypes";
import { tr } from "./i18n";
import { makeButton } from "./Button";
import { state } from "./chatStore";
import { $ } from "./dom";

// Each list can overflow independently, including the project and task lists.
export function observeSidebarList(list: HTMLElement | null) {
  if (!list) return;
  let frame = 0;
  const update = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const { scrollTop, clientHeight, scrollHeight } = list;
      list.classList.toggle(
        "has-more",
        clientHeight > 0 && scrollTop + clientHeight < scrollHeight - 2,
      );
    });
  };
  const resize = new ResizeObserver(update);
  const contents = new MutationObserver(update);
  list.addEventListener("scroll", update, { passive: true });
  resize.observe(list);
  contents.observe(list, { childList: true });
  return () => {
    resize.disconnect();
    contents.disconnect();
    list.removeEventListener("scroll", update);
    if (frame) cancelAnimationFrame(frame);
  };
}

export function createSidebar({
  SIDEBAR_CHAT_LIMIT,
  closeFloating,
  getFloating,
  hideTip,
  isOpenChat,
  menuKeys,
  openChat,
  openChatMenu,
  openFloating,
  refreshMetrics,
  setSelection,
  setSetting,
  setView,
  syncSegmented,
}: {
  SIDEBAR_CHAT_LIMIT: number;
  closeFloating(all?: boolean): void;
  getFloating(): Floating | null;
  hideTip(): void;
  isOpenChat(chat: Chat): boolean;
  menuKeys(menu: HTMLElement): void;
  openChat(chat: Chat): void;
  openChatMenu(anchor: HTMLElement, chat: Chat): void;
  openFloating(
    anchor: HTMLElement,
    menu: HTMLElement,
    opts?: MenuOptions,
  ): void;
  refreshMetrics(): void;
  setSelection(select: HTMLSelectElement, value: string): void;
  setSetting<K extends keyof Settings>(
    key: K,
    value: Settings[K],
  ): Promise<boolean>;
  setView(name: string): void;
  syncSegmented(instant?: boolean): void;
}) {
  /* ---------- sidebar: drag the edge to resize, collapse to a narrow icon bar ---------- */
  const SB = {
    min: 236,
    max: 400,
    def: 254,
    narrow: 68,
    collapseBelow: 182,
    expandAbove: 204,
  };
  const sidebarState = { width: SB.def, collapsed: false };
  let sbAnimTimer = 0;
  function sbMax() {
    return Math.max(
      SB.min,
      Math.min(SB.max, Math.round(window.innerWidth * 0.45)),
    );
  }
  function clampSb(w: number) {
    return Math.max(SB.min, Math.min(sbMax(), Math.round(w)));
  }
  function renderSidebar() {
    const sb = $("sidebar");
    sb.classList.toggle("collapsed", sidebarState.collapsed);
    sb.style.setProperty("--sb-w", sidebarState.width + "px");
    const tg = $("sidebarToggle");
    const label = sidebarState.collapsed
      ? tr("Развернуть панель")
      : tr("Свернуть панель");
    tg.dataset.tip = label;
    tg.setAttribute("aria-label", label);
    tg.setAttribute("aria-expanded", String(!sidebarState.collapsed));
    const chatsButton = $("chatsButton");
    chatsButton.setAttribute("aria-hidden", String(!sidebarState.collapsed));
    chatsButton.tabIndex = sidebarState.collapsed ? 0 : -1;
    $("sidebarResizer").setAttribute(
      "aria-valuenow",
      String(sidebarState.collapsed ? SB.narrow : sidebarState.width),
    );
    applyConnectionLook(false, false, true);
  }
  function saveSidebar() {
    setSetting("sidebar_width", sidebarState.width);
    setSetting("sidebar_collapsed", sidebarState.collapsed);
  }
  function animateSidebar() {
    const sb = $("sidebar");
    sb.classList.add("animating");
    clearTimeout(sbAnimTimer);
    sbAnimTimer = window.setTimeout(
      () => sb.classList.remove("animating"),
      320,
    );
  }
  function setSidebarCollapsed(v: boolean) {
    if (sidebarState.collapsed === v) return;
    closeFloating();
    hideTip();
    animateSidebar();
    sidebarState.collapsed = v;
    renderSidebar();
    saveSidebar();
  }
  function initSidebar() {
    const s = state.settings || {},
      sb = $("sidebar");
    sidebarState.width = clampSb(Number(s.sidebar_width) || SB.def);
    sidebarState.collapsed = s.sidebar_collapsed === true;
    sb.classList.add("no-anim");
    renderSidebar();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => sb.classList.remove("no-anim")),
    );
  }
  function setupSidebarControls() {
    const rz = $("sidebarResizer"),
      sb = $("sidebar");
    let dragging = false;
    rz.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      rz.setPointerCapture(e.pointerId);
      document.body.classList.add("resizing");
      closeFloating();
      hideTip();
      e.preventDefault();
    });
    rz.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const w = e.clientX - sb.getBoundingClientRect().left;
      if (sidebarState.collapsed) {
        if (w >= SB.expandAbove) {
          sidebarState.collapsed = false;
          sidebarState.width = clampSb(w);
          renderSidebar();
        }
      } else if (w < SB.collapseBelow) {
        sidebarState.collapsed = true;
        renderSidebar();
      } else {
        sidebarState.width = clampSb(w);
        renderSidebar();
      }
    });
    const stop = () => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("resizing");
      saveSidebar();
    };
    rz.addEventListener("pointerup", stop);
    rz.addEventListener("pointercancel", stop);
    rz.addEventListener("dblclick", () => {
      closeFloating();
      animateSidebar();
      sidebarState.collapsed = false;
      sidebarState.width = SB.def;
      renderSidebar();
      saveSidebar();
    });
    rz.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      closeFloating();
      animateSidebar();
      if (sidebarState.collapsed) {
        if (e.key === "ArrowRight") {
          sidebarState.collapsed = false;
        }
      } else if (e.key === "ArrowLeft" && sidebarState.width <= SB.min) {
        sidebarState.collapsed = true;
      } else
        sidebarState.width = clampSb(
          sidebarState.width + (e.key === "ArrowRight" ? 16 : -16),
        );
      renderSidebar();
      saveSidebar();
    });
    window.addEventListener("resize", () => {
      const w = clampSb(sidebarState.width);
      if (w !== sidebarState.width) {
        sidebarState.width = w;
        renderSidebar();
      }
    });
    $("sidebarToggle").onclick = () =>
      setSidebarCollapsed(!sidebarState.collapsed);
    $("chatsButton").onclick = () => toggleSidebarPopup($("chatsButton"), fillChatsPopup);
  }
  function toggleSidebarPopup(
    anchor: HTMLElement,
    fill: (menu: HTMLElement) => void | (() => void),
  ) {
    const floating = getFloating();
    if (floating && floating.anchor === anchor) {
      closeFloating();
      return;
    }
    hideTip();
    const menu = document.createElement("div");
    menu.className = "float-menu chats-popup";
    menu.setAttribute("role", "menu");
    const cleanup = fill(menu);
    menuKeys(menu);
    anchor.setAttribute("aria-expanded", "true");
    openFloating(anchor, menu, {
      side: "right",
      onClose() {
        anchor.setAttribute("aria-expanded", "false");
        cleanup?.();
      },
    });
    const first =
      menu.querySelector<HTMLElement>(".float-item.selected:enabled") ||
      menu.querySelector<HTMLElement>(".float-item:enabled");
    first?.focus({ preventScroll: true });
  }
  function fillChatsPopup(menu: HTMLElement) {
    const chats = [...state.chats].sort(
      (a, b) => (b.updated || 0) - (a.updated || 0),
    );
    const head = document.createElement("div");
    head.className = "sidebar-chats-heading";
    const ht = document.createElement("span");
    ht.textContent = tr("ВАШИ ЧАТЫ");
    head.append(ht);
    menu.append(head);
    const list = document.createElement("div");
    list.className = "popup-list";
    if (!chats.length) {
      const e = document.createElement("div");
      e.className = "popup-empty";
      e.textContent = tr("Здесь появятся ваши разговоры");
      list.append(e);
    }
    chats.slice(0, SIDEBAR_CHAT_LIMIT).forEach((chat) => {
      const title = chat.title || tr("Новый чат");
      const row = document.createElement("div");
      row.className = "popup-chat-row";
      const b = makeButton();
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.className =
        "float-item popup-chat-select" + (isOpenChat(chat) ? " selected" : "");
      const sp = document.createElement("span");
      sp.textContent = title;
      b.dataset.tip = title;
      b.dataset.tipAlways = "";
      b.dataset.tipOverflow = "";
      b.append(sp);
      b.onclick = () => {
        closeFloating();
        openChat(chat);
      };
      const dots = makeButton();
      dots.type = "button";
      dots.className = "chat-dots popup-chat-dots";
      dots.setAttribute("role", "menuitem");
      dots.dataset.tip = tr("Действия");
      dots.dataset.tipAlways = "";
      dots.setAttribute(
        "aria-label",
        tr("Действия с чатом «{title}»", { title }),
      );
      dots.setAttribute("aria-haspopup", "menu");
      dots.textContent = "•••";
      dots.onclick = (e) => {
        e.stopPropagation();
        openChatMenu(dots, chat);
      };
      row.append(b, dots);
      list.append(row);
    });
    if (chats.length > SIDEBAR_CHAT_LIMIT) {
      const b = makeButton();
      b.type = "button";
      b.className = "float-item";
      b.textContent = tr("Открыть всю историю");
      b.onclick = () => {
        closeFloating();
        setView("history");
      };
      list.append(b);
    }
    menu.append(list);
  }

  // Keep a single visibility transition per element so rapid toggles can reverse it.
  const sidebarTransitions = new WeakMap<
    HTMLElement,
    { show: boolean; animation: Animation }
  >();
  function setShown(element: HTMLElement, show: boolean, instant = false, offset = 12) {
    const current = sidebarTransitions.get(element);
    if (current?.show === show || (!current && element.hidden === !show))
      return;

    const readFrame = () => {
      const style = getComputedStyle(element);
      return {
        height: element.getBoundingClientRect().height + "px",
        marginTop: style.marginTop,
        marginBottom: style.marginBottom,
        paddingTop: style.paddingTop,
        paddingBottom: style.paddingBottom,
        borderTopWidth: style.borderTopWidth,
        borderBottomWidth: style.borderBottomWidth,
        opacity: style.opacity,
        translate: style.translate,
      };
    };
    const closed = {
      height: "0px",
      marginTop: "0px",
      marginBottom: "0px",
      paddingTop: "0px",
      paddingBottom: "0px",
      borderTopWidth: "0px",
      borderBottomWidth: "0px",
      opacity: 0,
      translate: "0px " + offset + "px",
    };
    const from = element.hidden ? closed : readFrame();
    current?.animation.cancel();
    sidebarTransitions.delete(element);
    element.classList.remove("sidebar-visibility-transition");
    element.inert = !show;
    if (instant || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.hidden = !show;
      return;
    }
    element.hidden = false;
    if (!element.getClientRects().length) {
      element.hidden = !show;
      return;
    }
    const to = show ? readFrame() : closed;
    element.classList.add("sidebar-visibility-transition");
    const animation = element.animate([from, to], {
      duration: show ? 340 : 300,
      easing: "cubic-bezier(.22,.61,.36,1)",
      fill: "both",
    });
    sidebarTransitions.set(element, { show, animation });
    animation.onfinish = () => {
      if (sidebarTransitions.get(element)?.animation !== animation) return;
      element.hidden = !show;
      animation.cancel();
      element.classList.remove("sidebar-visibility-transition");
      sidebarTransitions.delete(element);
    };
  }
  const METRIC_CARDS = [
    ["cpu_load", "metricCpu", "barCpu"],
    ["gpu_load", "metricGpu", "barGpu"],
    ["ram", "metricRam", "barRam"],
  ];
  function applyMetricCards(instant: boolean) {
    const selected = state.settings.metrics || [
      "cpu_load",
      "gpu_load",
      "ram",
      "model",
    ];
    for (const [key, label] of METRIC_CARDS)
      setShown(
        required($(label).closest<HTMLElement>(".metric-card")),
        selected.includes(key),
        instant,
      );
  }

  observeSidebarList($("sidebarChatList"));

  let metricsTimer = 0;
  function monitoringOn() {
    return state.settings.monitoring === true;
  }
  function applyMonitoring(instant = false) {
    const on = monitoringOn();
    applyMetricCards(true);
    setShown($("monitorSection"), on, instant);
    $("settingMonitoring").checked = on;
    $("metricOptions").classList.toggle("is-disabled", !on);
    document
      .querySelectorAll<HTMLInputElement>("[data-metric]")
      .forEach((c) => (c.disabled = !on));
    clearInterval(metricsTimer);
    metricsTimer = 0;
    if (on) {
      refreshMetrics();
      metricsTimer = window.setInterval(refreshMetrics, 1000);
    }
  }
  function applySidebarLabels(instant = false) {
    const labels = state.settings.sidebar_labels;
    const visible = !Array.isArray(labels) || labels.includes("connection");
    setShown($("connectionRow"), visible, instant);
    required(
      document.querySelector<HTMLInputElement>(
        '[data-sidebar-label="connection"]',
      ),
    ).checked = visible;
    /* the two extra options only make sense while the status itself is shown */
    const options = $("connectionOptions");
    options.classList.toggle("is-disabled", !visible);
    options
      .querySelectorAll<HTMLInputElement | HTMLButtonElement>("input,button")
      .forEach((c) => (c.disabled = !visible));
    applyConnectionLook(instant);
  }
  /* ---------- Ollama indicator: caption on/off and the position of the dot (kept on this device) ---------- */
  const CONN_KEY = "kernelai.connection";
  /* order of the places along the row; it decides which way the dot is "running" */
  const CONN_ORDER = { left: 0, collapsed: 0.5, center: 1, right: 2 };
  function connPrefs(): { text: boolean; pos: "left" | "center" | "right" } {
    let p: { text?: boolean; pos?: string } = {};
    try {
      p = JSON.parse(localStorage.getItem(CONN_KEY) || "{}") || {};
    } catch (e) {}
    return {
      text: p.text !== false,
      pos: p.pos === "right" || p.pos === "center" ? p.pos : "left",
    };
  }
  function saveConnPrefs(p: ReturnType<typeof connPrefs>) {
    try {
      localStorage.setItem(CONN_KEY, JSON.stringify(p));
    } catch (e) {
      /* best-effort, like drafts */
    }
  }
  let dotSpot: keyof typeof CONN_ORDER | null = null;
  /* light=true: called while the panel is dragged or toggled, so do nothing unless the dot has to change its place */
  function applyConnectionLook(instant = false, slow = false, light = false) {
    const row = $("connectionRow"),
      dot = $("connectionDot"),
      p = connPrefs();
    /* collapsed panel: always the centre of the narrow column; caption on: always the left edge */
    const spot = $("sidebar").classList.contains("collapsed")
      ? "collapsed"
      : p.text
        ? "left"
        : p.pos;
    if (light && dotSpot === spot) return;
    row.dataset.text = p.text ? "on" : "off";
    if (p.text) delete row.dataset.tipAlways;
    else
      row.dataset.tipAlways =
        ""; /* no caption -> the tooltip tells the status */
    row.classList.toggle("dot-slow", slow);
    const moved = dotSpot !== null && dotSpot !== spot;
    const from = dotSpot;
    dotSpot = spot;
    row.dataset.spot = spot;
    if (
      moved &&
      from !== null &&
      !instant &&
      !row.hidden &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      dot.dataset.dir = CONN_ORDER[spot] > CONN_ORDER[from] ? "right" : "left";
      dot.classList.remove("is-moving");
      void dot.offsetWidth;
      dot.classList.add("is-moving");
    }
    /* settings page */
    $("settingConnText").checked = p.text;
    setSelection($("settingConnPos"), p.pos);
    setShown($("connectionPosRow"), !p.text, instant, 0);
    syncSegmented(true);
  }
  $("connectionDot").addEventListener("animationend", (e) =>
    $("connectionDot").classList.remove("is-moving"),
  );
  $("settingConnText").onchange = (e) => {
    const p = connPrefs();
    p.text = $("settingConnText").checked;
    saveConnPrefs(p);
    applyConnectionLook(false, true);
  };
  $("settingConnPos").onchange = (e) => {
    const p = connPrefs();
    const pos = $("settingConnPos").value;
    if (pos === "left" || pos === "center" || pos === "right") p.pos = pos;
    saveConnPrefs(p);
    applyConnectionLook(false, true);
  };

  return {
    METRIC_CARDS,
    applyMetricCards,
    applyMonitoring,
    applySidebarLabels,
    initSidebar,
    monitoringOn,
    renderSidebar,
    setupSidebarControls,
    toggleSidebarPopup,
  };
}
