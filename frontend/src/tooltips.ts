import { $ } from "./dom";

const TOOLTIP_DELAY_MS = 1000;

export function createTooltips() {
  /* ---------- tooltips for icon-only controls ---------- */
  const tipEl = document.createElement("div");
  tipEl.className = "tooltip";
  tipEl.setAttribute("role", "tooltip");
  document.body.append(tipEl);
  let tipTarget: HTMLElement | null = null,
    tipTimer = 0;
  const liveTip = new MutationObserver(() => {
    if (tipTarget) renderTip(tipTarget);
  });
  function hideTip() {
    clearTimeout(tipTimer);
    liveTip.disconnect();
    tipTimer = 0;
    tipTarget = null;
    tipEl.classList.remove("show");
  }
  function showTip(el: HTMLElement, delay = 0) {
    hideTip();
    const inNarrowSidebar =
      el.closest(".sidebar") && $("sidebar").classList.contains("collapsed");
    if (!inNarrowSidebar && !("tipAlways" in el.dataset)) return;
    if ("tipOverflow" in el.dataset) {
      const t =
        el.querySelector(".sidebar-chat-title") ||
        el.querySelector("span") ||
        el;
      if (t.scrollWidth <= t.clientWidth + 1) return;
    }
    tipTarget = el;
    tipTimer = window.setTimeout(() => {
      if (tipTarget !== el) return;
      liveTip.observe(el, { attributeFilter: ["data-tip", "data-tip-sub"] });
      renderTip(el);
    }, delay);
  }
  function renderTip(el: HTMLElement) {
    if (!el.isConnected || el.hidden) return hideTip();
    const inNarrowSidebar = el.closest(".sidebar.collapsed");
    const text = el.dataset.tip || el.textContent.trim();
    if (!text) return hideTip();
    tipEl.replaceChildren();
    tipEl.classList.toggle("has-sub", !!el.dataset.tipSub);
    tipEl.classList.toggle("tip-round", "tipRound" in el.dataset);
    if (el.dataset.tipSub) {
      const t = document.createElement("span");
      t.className = "tip-title";
      t.textContent = text;
      const s = document.createElement("span");
      s.className = "tip-sub";
      s.textContent = el.dataset.tipSub;
      tipEl.append(t, s);
    } else tipEl.textContent = text;
    tipEl.style.left = "0px";
    tipEl.style.top = "0px";
    const r = el.getBoundingClientRect(),
      w = tipEl.offsetWidth,
      h = tipEl.offsetHeight,
      pos = inNarrowSidebar ? "right" : el.dataset.tipPos || "right";
    let x, y;
    if (pos === "top") {
      x = r.left + r.width / 2 - w / 2;
      y = r.top - h - 10;
    } else if (pos === "bottom") {
      x = r.left + r.width / 2 - w / 2;
      y = r.bottom + 10;
    } else {
      x = r.right + 10;
      y = r.top + r.height / 2 - h / 2;
    }
    x = Math.max(8, Math.min(x, window.innerWidth - w - 8));
    y = Math.max(8, Math.min(y, window.innerHeight - h - 8));
    tipEl.style.left = x + "px";
    tipEl.style.top = y + "px";
    tipEl.classList.add("show");
  }
  document.addEventListener("pointerover", (e) => {
    const el = (e.target as Element).closest?.<HTMLElement>("[data-tip]");
    if (!el) {
      if (tipTarget) hideTip();
    } else if (el !== tipTarget) showTip(el, TOOLTIP_DELAY_MS);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideTip();
  });
  document.addEventListener("pointerdown", hideTip, true);
  document.addEventListener(
    "scroll",
    (event) => {
      // Streaming a reply scrolls the message list, not the context button.
      if (
        tipTarget &&
        event.target instanceof Node &&
        event.target.contains(tipTarget)
      )
        hideTip();
    },
    true,
  );
  window.addEventListener("blur", hideTip);

  return { hideTip, showTip };
}
