import { makeButton } from "./Button";
import { tr } from "./i18n";

const ICON_COPY =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';
const ICON_CUT =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/></svg>';
const ICON_PASTE =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>';
const ICON_SELECT_ALL =
  '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/><path d="M7 8h10"/><path d="M7 16h6"/></svg>';

const NON_TEXT_INPUTS = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

type TextControl = HTMLInputElement | HTMLTextAreaElement;

function isTextControl(el: EventTarget | null): el is TextControl {
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !NON_TEXT_INPUTS.has((el.type || "text").toLowerCase());
  }
  return false;
}

function getEditableTarget(target: EventTarget | null): TextControl | null {
  if (isTextControl(target)) return target;
  if (target instanceof Element) {
    const found = target.closest("textarea, input");
    if (isTextControl(found)) return found;
  }
  return null;
}

function getContentEditableTarget(
  target: EventTarget | null,
): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest("[contenteditable]");
  if (el instanceof HTMLElement && el.isContentEditable) return el;
  return null;
}

function isSelectableContainer(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const hit = target.closest(
    ".message-content, .answer-code pre, .answer-code, .message, .kc-action pre, .kc-file, .kc-log, .kc-diff, .kc-request, .kc-status, .kc-timeline, .chat-scroll, .modal, .set-group, .model-card, .task-card",
  );
  return hit instanceof HTMLElement ? hit : null;
}

function replaceControlRange(
  el: TextControl,
  start: number,
  end: number,
  text: string,
) {
  el.focus({ preventScroll: true });
  try {
    el.setSelectionRange(start, end);
  } catch (e) {}

  let inserted = false;
  try {
    if (typeof document.execCommand === "function") {
      inserted = text
        ? document.execCommand("insertText", false, text)
        : document.execCommand("delete", false);
    }
  } catch (e) {
    inserted = false;
  }
  if (inserted) return;

  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  const next = el.value.slice(0, start) + text + el.value.slice(end);
  if (setter) setter.call(el, next);
  else el.value = next;
  const caret = start + text.length;
  try {
    el.setSelectionRange(caret, caret);
  } catch (e) {}
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function writeClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      ta.style.top = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (err) {
      return false;
    }
  }
}

async function readClipboard(): Promise<string | null> {
  try {
    return await navigator.clipboard.readText();
  } catch (e) {
    return null;
  }
}

function selectElementContents(el: HTMLElement) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function installContextMenu(options?: {
  onCopy?: () => void;
  onError?: (message: string) => void;
}) {
  let menu: HTMLDivElement | null = null;

  function close() {
    if (!menu) return;
    menu.remove();
    menu = null;
  }

  function makeItem(
    label: string,
    icon: string,
    disabled: boolean,
    action: () => void,
  ) {
    const b = makeButton();
    b.type = "button";
    b.className = "float-item";
    b.setAttribute("role", "menuitem");
    b.disabled = disabled;
    b.innerHTML = icon + "<span></span>";
    const span = b.lastElementChild;
    if (span) span.textContent = label;
    // Keep the text selection intact until the item click executes.
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    b.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      close();
      if (!disabled) action();
    });
    return b;
  }

  function openMenu(x: number, y: number, items: HTMLButtonElement[]) {
    close();
    if (!items.length) return;
    const el = document.createElement("div");
    el.className = "float-menu context-menu";
    el.setAttribute("role", "menu");
    el.append(...items);
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    document.body.appendChild(el);
    menu = el;

    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxX = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxY = Math.max(pad, window.innerHeight - rect.height - pad);
    el.style.left = Math.min(Math.max(pad, x), maxX) + "px";
    el.style.top = Math.min(Math.max(pad, y), maxY) + "px";
  }

  function onContextMenu(e: MouseEvent) {
    const target = e.target;
    if (target instanceof Element && target.closest(".float-menu")) {
      return;
    }

    const editable = getEditableTarget(target);
    if (editable) {
      e.preventDefault();
      const canEdit = !editable.readOnly && !editable.disabled;
      const start = editable.selectionStart ?? 0;
      const end = editable.selectionEnd ?? start;
      const selected = editable.value.slice(start, end);
      const hasSelection = end > start;
      const hasValue = editable.value.length > 0;

      const items: HTMLButtonElement[] = [];
      if (canEdit) {
        items.push(
          makeItem(tr("Вырезать"), ICON_CUT, !hasSelection, () => {
            void writeClipboard(selected).then((ok) => {
              if (ok) replaceControlRange(editable, start, end, "");
              else options?.onError?.(tr("Не удалось получить доступ к буферу обмена."));
            });
          }),
        );
      }
      items.push(
        makeItem(tr("Копировать"), ICON_COPY, !hasSelection, () => {
          void writeClipboard(selected).then((ok) => {
            if (ok) options?.onCopy?.();
            else options?.onError?.(tr("Не удалось получить доступ к буферу обмена."));
          });
        }),
      );
      if (canEdit) {
        items.push(
          makeItem(tr("Вставить"), ICON_PASTE, false, () => {
            void readClipboard().then((text) => {
              if (text !== null) {
                replaceControlRange(editable, start, end, text);
                return;
              }
              editable.focus({ preventScroll: true });
              try {
                editable.setSelectionRange(start, end);
              } catch (err) {}
              try {
                if (document.execCommand("paste")) return;
              } catch (err) {}
              options?.onError?.(
                tr("Не удалось вставить текст. Используйте Ctrl+V."),
              );
            });
          }),
        );
      }
      items.push(
        makeItem(tr("Выделить всё"), ICON_SELECT_ALL, !hasValue, () => {
          editable.focus({ preventScroll: true });
          editable.select();
        }),
      );
      openMenu(e.clientX, e.clientY, items);
      return;
    }

    const contentEditable = getContentEditableTarget(target);
    const selection = window.getSelection();
    const selectedText = selection?.toString() || "";
    const container = contentEditable || isSelectableContainer(target);

    if (!selectedText && !container) return;

    e.preventDefault();
    const items: HTMLButtonElement[] = [];
    if (contentEditable) {
      items.push(
        makeItem(tr("Вырезать"), ICON_CUT, !selectedText, () => {
          void writeClipboard(selectedText).then((ok) => {
            if (ok) {
              try {
                document.execCommand("delete");
              } catch (err) {}
            }
          });
        }),
      );
    }
    items.push(
      makeItem(tr("Копировать"), ICON_COPY, !selectedText, () => {
        void writeClipboard(selectedText).then((ok) => {
          if (ok) options?.onCopy?.();
        });
      }),
    );
    if (contentEditable) {
      items.push(
        makeItem(tr("Вставить"), ICON_PASTE, false, () => {
          void readClipboard().then((text) => {
            contentEditable.focus({ preventScroll: true });
            if (text !== null) {
              try {
                document.execCommand("insertText", false, text);
              } catch (err) {}
              return;
            }
            try {
              document.execCommand("paste");
            } catch (err) {}
          });
        }),
      );
    }
    if (container) {
      items.push(
        makeItem(tr("Выделить всё"), ICON_SELECT_ALL, false, () => {
          const scope =
            (target instanceof Element &&
              target.closest(
                ".answer-code pre, .message-content, .kc-action pre, .kc-file, .kc-log, .kc-diff, .kc-request",
              )) ||
            container;
          if (scope instanceof HTMLElement) {
            selectElementContents(scope);
          }
        }),
      );
    }
    openMenu(e.clientX, e.clientY, items);
  }

  function onPointerDown(e: PointerEvent) {
    if (menu && !(e.target instanceof Node && menu.contains(e.target))) {
      close();
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (menu && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  function onScroll() {
    close();
  }

  document.addEventListener("contextmenu", onContextMenu);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);
  document.addEventListener("scroll", onScroll, true);

  return () => {
    close();
    document.removeEventListener("contextmenu", onContextMenu);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", close);
    window.removeEventListener("blur", close);
    document.removeEventListener("scroll", onScroll, true);
  };
}
