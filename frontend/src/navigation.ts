export type Page = (
  | { view: "chat"; chatId: string | null }
  | { view: "settings"; tab: string; section: string; stage: string }
  | { view: "history" | "models" }
) & { scrollTop: number };

function samePage(a: Page, b: Page) {
  if (a.view === "chat") return b.view === "chat" && a.chatId === b.chatId;
  if (a.view === "settings")
    return (
      b.view === "settings" &&
      a.tab === b.tab &&
      (a.tab !== "appearance" ||
        (a.section === b.section &&
          (a.section !== "chat" || a.stage === b.stage)))
    );
  return a.view === b.view;
}

// Keep page visits separate from browser URLs and the theme editor's undo stack.
export function createNavigation(
  current: () => Page,
  restore: (page: Page) => Promise<boolean | "missing">,
  inCode: () => boolean,
) {
  const history = () => ({ back: [] as Page[], forward: [] as Page[] });
  const chatHistory = history(),
    codeHistory = history();
  const visits = () => (inCode() ? codeHistory : chatHistory);
  let moving = false;

  function record(previous: Page) {
    if (moving || samePage(previous, current())) return;
    const { back, forward } = visits();
    back.push(previous);
    if (back.length > 100) back.shift();
    forward.length = 0;
  }

  async function move(from: Page[], to: Page[]) {
    if (moving || document.querySelector('[aria-modal="true"]')) return;
    moving = true;
    try {
      const here = current();
      while (from.length) {
        const next = from[from.length - 1];
        const accepted = samePage(here, next) ? "missing" : await restore(next);
        if (accepted === false) return; // A cancelled prompt must not consume the visit.
        from.pop();
        if (accepted === "missing") continue;
        to.push(here);
        return;
      }
    } finally {
      moving = false;
    }
  }

  // WebView2 emits pointer, mouse and auxiliary click events for each side button.
  // Handle just the release. Block native navigation and accidental control clicks.
  function sideButton(event: MouseEvent) {
    if (event.button !== 3 && event.button !== 4) return;
    event.stopPropagation();
    if (event.type === "pointerdown") return;
    event.preventDefault();
    if (event.type !== "mouseup") return;
    const { back, forward } = visits();
    if (event.button === 3) void move(back, forward);
    else void move(forward, back);
  }
  window.addEventListener("pointerdown", sideButton, true);
  window.addEventListener("mousedown", sideButton, true);
  window.addEventListener("mouseup", sideButton, true);
  window.addEventListener("auxclick", sideButton, true);

  return { record };
}
