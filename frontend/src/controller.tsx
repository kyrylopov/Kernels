import { readOptions } from "./chatApi";
import type {
  Dialog,
  DialogResult,
  Floating,
  MenuOptions,
  SelectOptions,
  TipOptions,
} from "./uiTypes";
import type {
  Settings,
  DeveloperSettings,
  Chat,
  Attachment,
  ChatEvent,
} from "./chatApi";
import type { Message } from "./ChatMessage";
import { required } from "./dom";
import { errorMessage } from "./dom";
import { createInstallations } from "./installations";
import { createChatLayout } from "./chatLayout";
import { createNavigation, type Page } from "./navigation";
import { createVoice } from "./voice";
import { installContextMenu } from "./contextMenu";
import { createTooltips } from "./tooltips";
import { createSidebar } from "./sidebarControls";
import { sidebarLinks } from "./Sidebar";
import { App, WorkspaceIcon } from "./App";
import { positionComposerMenu } from "./ChatInput";
import { CodeWorkspace, type CodeUI } from "./code/CodeWorkspace";
import { startCodeSessionFresh } from "./code/codeStore";
import {
  state,
  beginGeneration,
  finishGeneration,
  setSendState,
} from "./chatStore";
import { ChatMessage, imageSrc } from "./ChatMessage";
import { formatEta, formatSpeed } from "./duration";
import { lang, tr, trb, translateDom, useLanguage } from "./i18n";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { Button, handleChoiceKeyDown, makeButton, snapshot } from "./Button";
import { History } from "./History";
import { ModelGrid, type Model } from "./ModelGrid";

import { api, sendMessage, type ChatOptions } from "./chatApi";
import { createAppearance } from "./appearance";
import { $ } from "./dom";
function setSelection(select: HTMLSelectElement, value: string) {
  select.value = value;
  select.dispatchEvent(new Event("sync-selection"));
}
export function connect() {
  flushSync(() =>
    createRoot(document.body).render(
      <App
        input={{
          send,
          attach: openAttachmentMenu,
          record: () => startMic(),
          change() {
            autoGrow();
            saveDraft();
          },
        }}
      />,
    ),
  );

  const codeRoot = createRoot($("codeRoot"));
  let codeActive = false;
  let codeActivity = { busy: false, pendingApproval: false, dirty: false };

  function renderWorkspace() {
    const foreground = codeActive && state.currentView === "chat";
    document.body.classList.toggle("code-active", codeActive);
    document.body.classList.toggle("code-foreground", foreground);
    $("codeRoot").hidden = !foreground;
    $("modeSwitchLabel").textContent = codeActive ? "Kernel Code" : "Kernel AI";
    required(modeSwitch.querySelector(".mode-switch-icon use"))
      .setAttribute("href", codeActive ? "#mode-code" : "#mode-chat");
    flushSync(() =>
      codeRoot.render(
        <CodeWorkspace active={codeActive} foreground={foreground} language={lang} ui={codeUI} />,
      ),
    );
  }
  async function switchWorkspace(active: boolean, remember = true) {
    if (!state.bootstrap) return false;
    if (active === codeActive && state.currentView === "chat") return true;
    return setView("chat", undefined, active, remember);
  }
  const modeSwitch = $("modeSwitch");
  modeSwitch.onclick = () => {
    const items = [false, true].map((code) => {
      const item = snapshot(
        <Button
          id={code ? "openCode" : "openChat"}
          role="menuitem"
          className={"mode-switch-item" + (codeActive === code ? " selected" : "")}
          aria-current={codeActive === code ? "true" : undefined}
        >
          <WorkspaceIcon code={code} />
          <span>
            <b>{code ? "Kernel Code" : "Kernel AI"}</b>
            <small>{code ? tr("Среда разработки с AI-агентом") : tr("Чат, модели, голос и настройки")}</small>
          </span>
        </Button>,
      ).firstElementChild as HTMLButtonElement;
      item.onclick = () => {
        closeFloating();
        modeSwitch.focus();
        void switchWorkspace(code);
      };
      return item;
    });
    toggleActionMenu(modeSwitch, items, { align: "left" });
  };
  window.addEventListener("code-activity", (e) => {
    codeActivity = (e as CustomEvent<typeof codeActivity>).detail;
    modeSwitch.classList.toggle("is-running", codeActivity.busy);
    modeSwitch.classList.toggle("needs-attention", codeActivity.pendingApproval);
  });
  window.addEventListener("code-needs-attention", () => {
    if (!document.querySelector('[aria-modal="true"]') && !appearance.hasUnsavedChanges())
      void switchWorkspace(true);
  });
  window.addEventListener("code-mic", (e) => {
    if (codeActive) void startMic((e as CustomEvent<{owner:string}>).detail.owner);
  });
  let toastTimer: number;
  const DRAFT_PREFIX = "kernelai.draft.";
  const SIDEBAR_CHAT_LIMIT = 100;
  const historyRoot = createRoot($("view-history"));
  function draftKey(chatId = state.chatId) {
    return DRAFT_PREFIX + (chatId || "new");
  }
  function stashAttachments() {
    const key = state.chatId || "new";
    if (state.attachments.length)
      state.attachmentDrafts.set(key, state.attachments);
    else state.attachmentDrafts.delete(key);
  }
  function discardChatDraft(chatId: string) {
    try {
      localStorage.removeItem(draftKey(chatId));
    } catch (e) {}
    const files = state.attachmentDrafts.get(chatId) || [];
    files.forEach((a) => {
      if (a.preview && a.preview.startsWith("blob:"))
        URL.revokeObjectURL(a.preview);
    });
    state.attachmentDrafts.delete(chatId);
  }
  function saveDraft(chatId = state.chatId) {
    flushComposerSwap();
    const input = $("promptInput");
    if (!input) return;
    try {
      const value = state.editingMessage?.previousText ?? input.value;
      if (value.trim()) localStorage.setItem(draftKey(chatId), value);
      else localStorage.removeItem(draftKey(chatId));
    } catch (e) {
      /* Drafts are best-effort when local storage is unavailable. */
    }
  }
  function restoreDraft(chatId = state.chatId) {
    const input = $("promptInput");
    if (!input) return;
    try {
      input.value = localStorage.getItem(draftKey(chatId)) || "";
    } catch (e) {
      input.value = "";
    }
    autoGrow();
  }
  async function confirmWindowClose() {
    if (document.querySelector('.modal-backdrop, .kc-dialog[open]')) return false;
    saveDraft();
    if (appearance.hasUnsavedChanges() && !(await appearance.confirmLeave(true)))
      return false;
    const codeWork = codeActivity.busy || codeActivity.dirty || codeActivity.pendingApproval;
    const hasWork = !!(
      codeWork || state.voiceStream || state.transcribing ||
      $("promptInput").value.trim() ||
      state.attachments.length ||
      state.attachmentDrafts.size ||
      state.pendingAttachments.length ||
      state.fileReadPending ||
      state.sendPending ||
      state.generating
    );
    if (!hasWork) return true;
    return !!(await uiConfirm({
      title: tr("Закрыть приложение?"),
      message: codeWork ? (lang === "en"
        ? "Closing stops ongoing work. Unsaved Code drafts and attachments will be lost."
        : "Текущая работа остановится. Несохранённые черновики Kernel Code и вложения будут потеряны.") : tr(
        "Текст черновика сохранён. Прикреплённые файлы и текущая генерация не сохраняются. Закрыть?",
      ),
      confirmText: tr("Закрыть"),
      cancelText: tr("Продолжить работу"),
    }));
  }
  window.confirmWindowClose = confirmWindowClose;

  /* ---------- language (Russian / English) ---------- */
  function setLanguage(next: string | undefined) {
    useLanguage(next);
    document.documentElement.lang = lang;
    appearance.languageChanged();
    translateDom(document.body);
    if (!state.bootstrap) return;
    renderSidebar();
    setSendState(viewingGeneration());
    syncModelSelect();
    renderModels();
    renderHistory();
    renderSidebarChats();
    setView(state.currentView || "chat");
    updateConnection();
    updateVoiceReadyText();
    renderTasks();
  }
  function updateConnection() {
    const o = state.bootstrap?.ollama;
    $("connectionDot").classList.toggle("online", !!o?.running);
    $("connectionText").textContent = o?.running
      ? tr("Ollama подключена")
      : tr("Ollama не запущена");
  }
  let windowMaximized = false;
  function setWindowMaximized(maximized: boolean) {
    windowMaximized = maximized;
    document.body.classList.toggle("window-maximized", maximized);
    const button = $("windowMaximize"),
      label = maximized ? tr("Восстановить") : tr("Развернуть");
    button.textContent = maximized ? "❐" : "□";
    button.dataset.tip = label;
    button.setAttribute("aria-label", label);
  }
  async function toggleWindowSize() {
    try {
      setWindowMaximized(!!(await api().toggle_maximize()));
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  }
  function refreshStartupData() {
    if (!window.pywebview?.api || !state.bootstrap) return;
    api()
      .get_chats()
      .then((chats) => {
        // A history_changed event may arrive first if the user starts a chat immediately.
        if (!state.startupChatsUpdated) {
          state.chats = chats || [];
          renderSidebarChats();
          renderHistory();
        }
      })
      .catch(() => {});
    api()
      .get_models()
      .then((models) => {
        state.models = models || [];
        syncModelSelect();
        renderModels();
      })
      .catch(() => {});
    api()
      .get_voice_status()
      .then((status) => {
        if (state.bootstrap?.voice)
          state.bootstrap.voice.ready = !!(status && status.ready);
        updateVoiceReadyText();
      })
      .catch(() => {});
  }
  let lastOllamaRunning = false;
  async function refreshConnection() {
    if (!window.pywebview?.api || !state.bootstrap) return;
    try {
      const status = await api().get_connection_status();
      const running = !!status.running;
      const cameOnline = running && !lastOllamaRunning;
      lastOllamaRunning = running;
      if (state.bootstrap.ollama) {
        state.bootstrap.ollama.installed = !!status.installed || running;
        state.bootstrap.ollama.running = running;
      }
      updateConnection();
      $("installOllama").hidden = !!state.bootstrap?.ollama?.installed;
      // Ollama may finish starting after the first frame. Reload installed
      // models when it comes online so the chat shows them without a manual
      // "Обновить" click and without mistaking a slow start for an empty list.
      if (cameOnline && state.bootstrap?.ollama?.installed) {
        api()
          .get_models()
          .then((models) => {
            state.models = models || [];
            syncModelSelect();
            renderModels();
          })
          .catch(() => {});
        window.dispatchEvent(new CustomEvent("ollama-online"));
      }
    } catch (e) {
      /* status refresh is best-effort; do not interrupt the interface */
    }
  }
  function updateVoiceReadyText() {
    const v = state.bootstrap?.voice;
    $("voiceReadyText").textContent = v?.ready
      ? tr("Whisper готов к работе.")
      : tr("При первом использовании компоненты будут скачаны.");
  }
  /* ---------- icons ---------- */
  const ICON_EDIT =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
  const ICON_TRASH =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><use href="#trash"/></svg>';
  const ICON_X =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  const ICON_FILE =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2v6h6"/></svg>';
  /* ---------- floating menus (custom dropdowns, chat menu) ---------- */
  let floating: Floating | null = null;
  function closeFloating(all = true) {
    if (!floating) return;
    const f = floating;
    floating = f.parent;
    f.menu.remove();
    f.anchor.classList.remove("open");
    if (f.onClose) f.onClose();
    if (all && floating) closeFloating();
  }
  function openFloating(
    anchor: HTMLElement,
    menu: HTMLElement,
    opts: MenuOptions = {},
  ) {
    const parent = opts.parent || null;
    if (!parent) closeFloating();
    document.body.append(menu);
    const r = opts.rect || anchor.getBoundingClientRect();
    if (opts.matchWidth) menu.style.minWidth = r.width + "px";
    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    if (opts.side === "above")
      menu.style.maxHeight = Math.max(0, r.top - 14) + "px";
    const mw = menu.offsetWidth,
      mh = menu.offsetHeight;
    let left, top;
    if (opts.side === "right") {
      const panel = anchor.closest(".chat-options");
      const bounds = panel ? panel.getBoundingClientRect() : r;
      const gap = panel ? 6 : 10;
      const right = bounds.right + gap;
      left = right + mw <= innerWidth - 8 ? right : bounds.left - gap - mw;
      top = Math.max(8, Math.min(r.top, window.innerHeight - mh - 8));
    } else if (opts.side === "above") {
      left = r.left;
      top = r.top - mh - 6;
    } else {
      left = opts.align === "right" ? r.right - mw : r.left;
      top = r.bottom + 6;
      if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    }
    left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    menu.style.visibility = "";
    anchor.classList.add("open");
    floating = { menu, anchor, parent, onClose: opts.onClose };
  }
  function menuKeys(menu: HTMLElement) {
    menu.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...menu.querySelectorAll<HTMLButtonElement>("button:enabled")];
      if (!items.length) return;
      const i = items.findIndex((item) => item === document.activeElement);
      const next =
        e.key === "ArrowDown"
          ? (i + 1) % items.length
          : i <= 0
            ? items.length - 1
            : i - 1;
      items[next].focus();
    });
  }
  document.addEventListener("pointerdown", (e) => {
    if (
      floating &&
      !floating.menu.contains(e.target instanceof Node ? e.target : null) &&
      !floating.anchor.contains(e.target instanceof Node ? e.target : null)
    )
      closeFloating(
        !floating.parent?.menu.contains(
          e.target instanceof Node ? e.target : null,
        ),
      );
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && floating) {
      e.preventDefault();
      const a = floating.anchor;
      closeFloating(false);
      a.focus();
    }
  });
  window.addEventListener("resize", () => closeFloating());
  document.addEventListener(
    "scroll",
    (e) => {
      if (
        floating &&
        !floating.menu.contains(e.target instanceof Node ? e.target : null)
      )
        closeFloating();
    },
    true,
  );

  /* ---------- custom select (replaces the native dropdown list) ---------- */
  function openChoiceList(
    btn: HTMLElement,
    choices: { label: string; selected: boolean; choose: () => void }[],
    opts: SelectOptions = {},
  ) {
    if (floating && floating.anchor === btn) {
      closeFloating();
      return;
    }
    const menu = document.createElement("div");
    menu.className =
      "float-menu" + (opts.menuClass ? " " + opts.menuClass : "");
    menu.setAttribute("role", "listbox");
    choices.forEach(({ label, selected, choose }) => {
      const it = makeButton();
      it.type = "button";
      it.className = "float-item" + (selected ? " selected" : "");
      it.setAttribute("role", "option");
      it.setAttribute("aria-selected", String(selected));
      const t = document.createElement("span");
      t.textContent = label;
      it.append(t);
      it.onclick = () => {
        closeFloating();
        if (!selected) choose();
        btn.focus();
      };
      menu.append(it);
    });
    if (opts.footer) {
      const footer = opts.footer;
      const add = makeButton();
      add.type = "button";
      add.className = "float-item choice-add-model";
      add.textContent = footer.label;
      add.onclick = () => {
        closeFloating();
        footer.action();
      };
      menu.append(add);
    }
    menuKeys(menu);
    openFloating(btn, menu, {
      side: btn.closest(".chat-options") ? "right" : undefined,
      matchWidth: true,
      align: opts.align,
      onClose: () => btn.setAttribute("aria-expanded", "false"),
    });
    btn.setAttribute("aria-expanded", "true");
    const cur =
      menu.querySelector<HTMLElement>(".selected") ||
      (menu.firstElementChild as HTMLElement);
    if (cur) {
      cur.focus({ preventScroll: true });
      cur.scrollIntoView({ block: "nearest" });
    }
  }

  function enhanceSelect(sel: HTMLSelectElement, opts: SelectOptions = {}) {
    if (sel.dataset.enhanced) return;
    sel.dataset.enhanced = "1";
    const wrap = document.createElement("div");
    wrap.className = "cselect" + (opts.wrapClass ? " " + opts.wrapClass : "");
    const btn = makeButton();
    btn.type = "button";
    btn.className = opts.btnClass || "set-select cs-btn";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    const label = document.createElement("span");
    label.className = "cs-label";
    btn.append(label);
    if (opts.model) {
      const icon = document.createElement("span");
      icon.className = "model-picker-icon";
      icon.innerHTML =
        '<svg viewBox="0 0 24 24" class="ico"><path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/></svg>';
      btn.prepend(icon);
    }
    sel.classList.remove("set-select");
    sel.classList.add("cs-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");
    required(sel.parentNode).insertBefore(wrap, sel);
    wrap.append(btn, sel);
    const update = () => {
      const o = sel.options[sel.selectedIndex];
      label.textContent = o ? o.textContent : "";
      if (opts.model) updateModelTrigger();
      if (opts.pulse) btn.classList.toggle("is-empty", !sel.value);
    };
    sel.addEventListener("sync-selection", update);
    new MutationObserver(update).observe(sel, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    sel.addEventListener("change", update);
    update();
    const open = () => openChoiceList(
      btn,
      [...sel.options].filter((o) => !o.disabled).map((o) => ({
        label: o.textContent,
        selected: o.selected,
        choose: () => {
          sel.selectedIndex = o.index;
          update();
          sel.dispatchEvent(new Event("change"));
        },
      })),
      opts,
    );
    btn.onclick = open;
    btn.addEventListener("keydown", handleChoiceKeyDown);
  }

  /* ---------- dialogs (replace browser confirm / prompt) ---------- */
  function openModal({
    title,
    message = "",
    input = null,
    confirmText = tr("Ок"),
    cancelText = tr("Отмена"),
    skipText,
    danger = false,
    hideCancel = false,
  }: Dialog) {
    closeFloating();
    return new Promise<DialogResult>((resolve) => {
      const prev = document.activeElement as HTMLElement;
      const back = document.createElement("div");
      back.className = "modal-backdrop";
      const box = document.createElement("div");
      box.className = "modal";
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      const h = document.createElement("h3");
      h.textContent = title;
      box.append(h);
      if (message) {
        const p = document.createElement("p");
        p.textContent = message;
        box.append(p);
      }
      let field: HTMLInputElement | null = null;
      if (input) {
        field = document.createElement("input");
        field.className = "modal-input";
        field.value = input.value || "";
        field.placeholder = input.placeholder || "";
        field.maxLength = input.maxLength || 120;
        field.setAttribute("aria-label", title);
        box.append(field);
      }
      const actions = document.createElement("div");
      actions.className = "modal-actions";
      const cancel = makeButton();
      cancel.type = "button";
      cancel.className = "set-button";
      cancel.textContent = cancelText;
      const ok = makeButton();
      ok.type = "button";
      ok.className = "set-button " + (danger ? "danger" : "primary");
      ok.textContent = confirmText;
      if (hideCancel) actions.append(ok);
      else actions.append(cancel, ok);
      box.append(actions);
      back.append(box);
      document.body.append(back);
      const finish = (v: DialogResult) => {
        document.removeEventListener("keydown", onKey, true);
        back.remove();
        if (prev && prev.focus) prev.focus();
        resolve(v);
      };
      const accept = () => finish(field ? field.value : true);
      const reject = () => finish(field ? null : false);
      function onKey(e: KeyboardEvent) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          reject();
          return;
        }
        if (e.key === "Enter" && field && document.activeElement === field) {
          e.preventDefault();
          accept();
          return;
        }
        if (e.key === "Tab") {
          const f = [...box.querySelectorAll<HTMLElement>("input,button")];
          const i = f.indexOf(document.activeElement as HTMLElement);
          e.preventDefault();
          f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
        }
      }
      document.addEventListener("keydown", onKey, true);
      back.addEventListener("pointerdown", (e) => {
        if (e.target === back) reject();
      });
      if (skipText) {
        const skip = makeButton();
        skip.type = "button";
        skip.className = "set-button";
        skip.textContent = skipText;
        skip.onclick = () => finish("skip");
        actions.insertBefore(skip, ok);
      }
      cancel.onclick = reject;
      ok.onclick = accept;
      if (field) {
        field.focus();
        field.select();
      } else (danger && !hideCancel ? cancel : ok).focus();
    });
  }
  const uiConfirm = (opts: Dialog) => openModal(opts);
  const {
    cancelModelPull,
    installOllamaFlow,
    installVoiceFlow,
    installWhisperFlow,
    keepTaskResult,
    pullModelFlow,
    renderTasks,
    startDevInstallSimulation,
    stopDevInstallSimulation,
    taskEnd,
    taskSet,
    tasks,
  } = createInstallations({ ICON_X, renderModels, setTip, toast, uiConfirm });
  const { playingSpeech, speakText, startMic, ttsVolumePercent } = createVoice({
    autoGrow,
    draftKey,
    installVoiceFlow,
    installWhisperFlow,
    openModal,
    saveDraft,
    setSetting,
    toast,
    uiConfirm,
  });
  const appearance = createAppearance({
    toast,
    uiConfirm,
    uiPrompt,
    createMessage,
    applyTheme,
    enhanceSelect,
    visitPage,
  });
  async function uiPrompt(
    opts: Dialog & { value?: string; placeholder?: string },
  ) {
    const v = await openModal({
      ...opts,
      input: { value: opts.value, placeholder: opts.placeholder },
    });
    return typeof v === "string" ? v.trim() : null;
  }

  /* ---------- chat actions (sidebar and history share them) ---------- */
  async function renameChat(chat: Chat) {
    const name = await uiPrompt({
      title: tr("Переименовать чат"),
      value: chat.title || "",
      placeholder: tr("Название чата"),
      confirmText: tr("Сохранить"),
    });
    if (!name || name === chat.title) return;
    let r = null;
    try {
      r = await api().rename_chat(chat.id, name);
    } catch (e) {
      r = { ok: false, error: errorMessage(e) };
    }
    if (r && r.ok) {
      state.chats = await api().get_chats();
      renderHistory();
      renderSidebarChats();
      toast(tr("Название изменено"));
    } else toast((r && r.error) || tr("Не удалось переименовать чат"));
  }
  async function deleteChats(chats: Chat[], scope: "single" | "selected" | "all") {
    if (!chats.length || state.sendPending) return false;
    if (state.fileReadPending) {
      toast(tr("Дождитесь обработки вложений."));
      return false;
    }
    const ids = new Set(chats.map((chat) => chat.id));
    const single = scope === "single";
    const ok = await uiConfirm({
      title: single
        ? tr("Удалить чат?")
        : scope === "all" ? tr("Удалить всю историю?") : tr("Удалить выбранные чаты?"),
      message: single
        ? tr("«{title}» будет удалён без возможности восстановления.", {
            title: chats[0].title || tr("Новый чат"),
          })
        : tr(
            scope === "all"
              ? "Будет удалена вся история ({n}). Восстановить чаты будет невозможно."
              : "Выбрано чатов для удаления: {n}. Восстановить их будет невозможно.",
            { n: ids.size },
          ),
      confirmText: tr("Удалить"),
      danger: true,
    });
    if (!ok) return false;
    try {
      const result = await (single
        ? api().delete_chat(chats[0].id)
        : api().delete_chats([...ids]));
      if (!result.ok) {
        toast(trb(result.error) || tr("Не удалось удалить чаты"));
        return false;
      }
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
      return false;
    }
    if (state.genChatId && ids.has(state.genChatId)) abandonGeneration();
    if (state.chatId && ids.has(state.chatId)) {
      flushComposerSwap();
      cancelMessageEdit();
      state.attachments.forEach((a) => {
        if (a.preview?.startsWith("blob:")) URL.revokeObjectURL(a.preview);
      });
      loadChat(null);
    }
    ids.forEach(discardChatDraft);
    state.chats = state.chats.filter((item) => !ids.has(item.id));
    renderHistory();
    renderSidebarChats();
    toast(single ? tr("Чат удалён") : tr("Удалено чатов: {n}", { n: ids.size }));
    return true;
  }
  /* the generation of a chat that no longer exists: forget it, late events from the backend are ignored by task_id */
  function abandonGeneration() {
    finishGeneration();
    setSendState(false);
  }
  /* true only while the chat on screen is the chat that is being generated */
  function viewingGeneration() {
    return (
      !!state.generating &&
      !!state.genChatId &&
      state.chatId === state.genChatId
    );
  }
  function openChatMenu(anchor: HTMLElement, chat: Chat) {
    if (floating && floating.anchor === anchor) {
      closeFloating(false);
      return;
    }
    const fromPopup = !!floating && floating.menu.contains(anchor);
    const anchorRect = fromPopup ? anchor.getBoundingClientRect() : null;
    const menuAnchor = anchor;
    const menu = document.createElement("div");
    menu.className = "float-menu";
    menu.setAttribute("role", "menu");
    const item = menuItem;
    menu.append(item(tr("Переименовать"), ICON_EDIT, "", () => renameChat(chat)));
    menu.append(item(tr("Экспорт"), ICON_FILE, "", () => exportChat(chat)));
    menu.append(item(tr("Удалить"), ICON_TRASH, "danger", () => deleteChats([chat], "single")));
    anchor.setAttribute("aria-expanded", "true");
    const onClose = () => anchor.setAttribute("aria-expanded", "false");
    menuKeys(menu);
    openFloating(
      menuAnchor,
      menu,
      fromPopup
        ? { side: "right", rect: anchorRect, parent: floating, onClose }
        : { align: "right", onClose },
    );
    (menu.firstElementChild as HTMLElement).focus({ preventScroll: true });
  }

  function toast(message: string) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => el.classList.remove("show"), 2800);
  }
  let settingsTab = "general";
  function scrollArea(view: string) {
    if (codeActive && view === "chat")
      return document.getElementById("codeMessages") || $("codeRoot");
    return $(view === "chat" ? "chatScroll" : "view-" + view);
  }
  function currentPage(): Page {
    const view = state.currentView;
    const scrollTop = scrollArea(view).scrollTop;
    if (view === "settings")
      return { view, tab: settingsTab, ...appearance.location(), scrollTop };
    if (view === "history" || view === "models") return { view, scrollTop };
    return { view: "chat", chatId: state.chatId, scrollTop };
  }
  const navigation = createNavigation(currentPage, async (page) => {
    closeFloating();
    hideTip();
    let accepted: boolean;
    if (!codeActive && page.view === "chat" && page.chatId !== state.chatId) {
      const chat = state.chats.find((c) => c.id === page.chatId);
      if (page.chatId && !chat) return "missing";
      accepted = await openChat(chat ?? null);
    } else {
      accepted = await setView(page.view);
      if (accepted && page.view === "settings") showSettingsTab(page.tab, page);
    }
    if (!accepted) return false;
    const area = scrollArea(page.view);
    area.style.scrollBehavior = "auto";
    area.scrollTop = page.scrollTop;
    area.style.scrollBehavior = "";
    return true;
  }, () => codeActive);
  function visitPage(change: () => void) {
    const previous = currentPage();
    change();
    navigation.record(previous);
  }
  // Models, history and settings are pages within either workspace.
  async function setView(name: string, prepare?: () => void, code = codeActive, remember = true) {
    const switching = code !== codeActive;
    if (
      (switching || (codeActive && state.currentView === "chat" && name !== "chat")) &&
      (state.voiceStream || state.micStarting || state.micStopping || state.transcribing)
    ) {
      toast(lang === "en" ? "Finish dictation first." : "Сначала завершите диктовку.");
      return false;
    }
    if (
      state.currentView === "settings" &&
      name !== "settings" &&
      appearance.hasUnsavedChanges() &&
      !(await appearance.confirmLeave(false))
    ) return false;
    const previous = currentPage();
    closeFloating();
    hideTip();
    if (switching && code) saveDraft();
    if (codeActive && (switching || name === "settings")) {
      setSelection($("settingThinking"), state.settings.thinking_level || "medium");
      if (switching && !state.chatId && state.settings.model) setModelSelect(state.settings.model);
    }
    prepare?.();
    closeChatOptions();
    if (previous.view === "settings" && name !== "settings") clearUpdateStatus();
    codeActive = code;
    state.currentView = name;
    if ((previous.view === "chat") !== (name === "chat")) renderSidebarChats();
    const showCode = codeActive && name === "chat";
    $("modelPicker").hidden = name !== "chat" || showCode;
    document
      .querySelectorAll<HTMLElement>(".main > .view")
      .forEach((v) => v.classList.toggle("active", !showCode && v.id === `view-${name}`));
    document
      .querySelectorAll<HTMLElement>(".sidebar-nav [data-view]")
      .forEach((v) => {
        const current = v.dataset.view === name;
        v.classList.toggle("active", current);
        if (current) v.setAttribute("aria-current", "page");
        else v.removeAttribute("aria-current");
      });
    const titles: Record<string, string> = {
      chat: "Чат",
      models: "Модели",
      history: "История",
      settings: "Настройки",
    };
    if (!showCode) $("pageTitle").textContent = tr(titles[name]);
    if (codeActive || switching) renderWorkspace();
    if (switching && remember)
      void setSetting("last_workspace", codeActive ? "kernel_code" : "kernel_ai");
    if (switching && !codeActive) {
      syncChatLayout();
      $("promptInput").focus();
    }
    updateChatContextMeter();
    if (name === "settings") syncSegmented(true);
    if (!switching) navigation.record(previous);
    return true;
  }
  const { deferComposerSwap, flushComposerSwap, syncChatLayout } =
    createChatLayout();
  const messagesRoot = createRoot($("messages"));
  const actions = {
    copy: copyText,
    speak: speakText,
    retry(index: number, anchor: HTMLButtonElement) {
      const styles = [
        ["", "Повторить"], ["other", "Другой вариант"], ["detailed", "Подробнее"],
        ["short", "Короче"], ["simple", "Проще"], ["precise", "Точнее, без выдумок"],
        ["creative", "Креативнее"], ["custom", "Свои пожелания"],
      ];
      const owner = state.chatId;
      toggleActionMenu(anchor, styles.map(([style, label]) =>
        menuItem(tr(label), "", "", async () => {
          const hint = style === "custom" ? await openModal({
            title: tr("Свои пожелания"), input: { maxLength: 2000 }, confirmText: tr("Повторить"),
          }) : "";
          if (owner !== state.chatId || typeof hint !== "string" || (style === "custom" && !hint.trim())) return;
          await regenerate(index, style, hint.trim());
        })), { align: "right" });
    },
    menu: openMessageMenu,
    view: openImageViewer,
  };
  function formatTokenShort(n: number) {
    if (n >= 1000) {
      const k = n / 1000;
      return k >= 100 || Number.isInteger(k) ? Math.round(k) + "k" : k.toFixed(1) + "k";
    }
    return String(n);
  }
  function updateChatContextMeter() {
    const meter = $("chatContextMeter");
    const ring = document.getElementById("chatContextRing");
    const label = document.getElementById("chatContextLabel");
    if (!meter || !ring || !label) return;
    const inChat =
      $("view-chat").classList.contains("active") && state.history.length > 0;
    const last = [...state.history]
      .reverse()
      .find((m) => m.context_limit || m.context_tokens != null);
    if (!inChat || !last || !last.context_limit || last.context_tokens == null) {
      meter.hidden = true;
      return;
    }
    const used = last.context_tokens;
    const limit = last.context_limit;
    const pct = Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
    const detail = `${last.context_exact === false ? "≈ " : ""}${used.toLocaleString()} / ${limit.toLocaleString()} (${pct}%)`;
    const stroke =
      pct >= 90
        ? "var(--danger)"
        : pct >= 75
          ? "var(--tone-e2aa5e, #e2aa5e)"
          : "var(--accent2)";
    ring.setAttribute("stroke-dashoffset", String(100 - pct));
    ring.setAttribute("stroke", stroke);
    ring.setAttribute("opacity", pct ? "1" : "0");
    label.textContent = formatTokenShort(used);
    meter.dataset.tip = tr("Контекст");
    meter.dataset.tipSub = detail;
    meter.setAttribute("aria-label", tr("Контекст") + " · " + detail);
    meter.hidden = false;
  }
  function renderConversation(stage = "", error = "") {
    const pending = viewingGeneration();
    flushSync(() =>
      messagesRoot.render(
        <>
          {state.history.map((m, i) => (
            <ChatMessage
              key={i}
              language={lang}
              message={m}
              index={i}
              actions={actions}
            />
          ))}
          {(pending || error) && (
            <ChatMessage
              language={lang}
              message={{ role: "assistant", content: state.liveRaw }}
              animate
              index={state.history.length}
              actions={actions}
              stage={state.liveRaw ? "" : stage || tr("Думаю…")}
              error={error}
            />
          )}
        </>,
      ),
    );
    updateChatContextMeter();
  }
  function renderWelcome() {
    renderConversation();
    $("chatScroll").scrollTop = $("chatScroll").scrollHeight;
    syncChatLayout();
  }
  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast(tr("Скопировано"));
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  }
  function createMessage(
    role: Message["role"],
    content: string,
    data: Partial<Message> = {},
  ) {
    return {
      wrap: required(
        snapshot(
          <ChatMessage
            language={lang}
            message={{ role, content, ...data }}
            index={-1}
          />,
        ).firstElementChild,
      ),
    };
  }
  /* ---------- pictures: data URLs, in-app viewer ---------- */
  function openImageViewer(src: string, name: string) {
    closeFloating();
    hideTip();
    const prev = document.activeElement as HTMLElement;
    const back = document.createElement("div");
    back.className = "lightbox";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-label", name || tr("Изображение"));
    const stage = document.createElement("div");
    stage.className = "lightbox-stage";
    const img = document.createElement("img");
    img.className = "lightbox-img";
    img.src = src;
    img.alt = name || "";
    img.style.gridColumn = "2";
    img.style.gridRow = "1";
    img.draggable = false;
    const close = makeButton();
    close.type = "button";
    close.className = "lightbox-close";
    close.innerHTML = ICON_X;
    close.setAttribute("aria-label", tr("Закрыть"));
    close.dataset.tip = tr("Закрыть");
    close.dataset.tipAlways = "";
    close.dataset.tipPos = "bottom";
    stage.append(img, close);
    back.append(stage);
    document.body.append(back);
    let closed = false;
    const finish = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey, true);
      hideTip();
      back.classList.add("closing");
      window.setTimeout(() => back.remove(), 150);
      if (prev && prev.focus) prev.focus();
    };
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        close.focus();
      }
    }
    document.addEventListener("keydown", onKey, true);
    back.addEventListener("pointerdown", (e) => {
      if (e.target === img || close.contains(e.target as Node)) return;
      finish();
    });
    close.onclick = finish;
    close.focus({ preventScroll: true });
  }
  function attachmentsFromMessage(m: Message) {
    const out: Attachment[] = [];
    (m.images || []).forEach((b64, i) =>
      out.push({
        name: (m.image_names || [])[i] || "image",
        kind: "image",
        data: b64,
        preview: imageSrc(b64),
      }),
    );
    (m.files || []).forEach((f) =>
      out.push({
        name: f.name || "file",
        kind: "file_text",
        text: f.content || "",
      }),
    );
    return out;
  }
  function menuItem(label: string, icon: string, cls: string, fn: () => void) {
    const b = makeButton();
    b.type = "button";
    b.className = "float-item " + cls;
    b.setAttribute("role", "menuitem");
    b.innerHTML = icon + "<span></span>";
    required(b.lastChild).textContent = label;
    b.onclick = () => {
      closeFloating();
      fn();
    };
    return b;
  }
  function toggleActionMenu(
    anchor: HTMLElement,
    items: HTMLButtonElement[],
    options: MenuOptions,
  ) {
    if (floating?.anchor === anchor) {
      closeFloating();
      return;
    }
    hideTip();
    const menu = document.createElement("div");
    menu.className = "float-menu";
    menu.setAttribute("role", "menu");
    menu.append(...items);
    menuKeys(menu);
    anchor.setAttribute("aria-expanded", "true");
    openFloating(anchor, menu, {
      ...options,
      onClose: () => anchor.setAttribute("aria-expanded", "false"),
    });
    (items.find((item) => item.classList.contains("selected")) ?? items[0])
      .focus({ preventScroll: true });
  }
  function openMessageMenu(anchor: HTMLElement, index: number) {
    toggleActionMenu(anchor, [
      menuItem(tr("Изменить"), ICON_EDIT, "", () => editMessage(index)),
      menuItem(tr("Удалить"), ICON_TRASH, "danger", () => deleteMessage(index)),
    ], { align: "right" });
  }
  async function deleteMessage(index: number) {
    if (viewingGeneration() || state.sendPending) return;
    if (state.editingMessage) cancelMessageEdit();
    const m = state.history[index];
    if (!m) return;
    const pair =
      m.role === "user" &&
      state.history[index + 1] &&
      state.history[index + 1].role === "assistant";
    const rest = state.history.filter(
      (_, i) => i !== index && !(pair && i === index + 1),
    );
    let message = pair
      ? tr("Сообщение и ответ модели на него будут удалены.")
      : tr("Сообщение будет удалено.");
    if (!rest.length && state.chatId)
      message +=
        " " + tr("Это последнее сообщение, поэтому чат тоже будет удалён.");
    const ok = await uiConfirm({
      title: tr("Удалить сообщение?"),
      message,
      confirmText: tr("Удалить"),
      danger: true,
    });
    if (!ok) return;
    if (state.chatId) {
      const r = await api().replace_chat_messages(state.chatId, rest);
      if (!r || !r.ok) {
        toast((r && r.error) || tr("Не удалось удалить сообщение"));
        return;
      }
      if (r.deleted) {
        state.chatId = null;
        state.chats = await api().get_chats();
        renderSidebarChats();
        renderHistory();
      }
    }
    state.history = rest;
    renderWelcome();
    toast(tr("Сообщение удалено"));
  }
  async function editMessage(index: number) {
    if (state.generating || state.sendPending) return;
    const m = state.history[index];
    if (!m || m.role !== "user") return;
    if (state.editingMessage) cancelMessageEdit();
    state.editingMessage = {
      index,
      chatId: state.chatId,
      previousText: $("promptInput").value,
      previousAttachments: state.attachments,
    };
    state.attachments = attachmentsFromMessage(m);
    renderAttachments();
    $("promptInput").value = m.content || "";
    autoGrow();
    $("editModeBar").hidden = false;
    saveDraft();
    $("promptInput").focus();
  }
  function cancelMessageEdit() {
    const edit = state.editingMessage;
    if (!edit) return;
    state.attachments.forEach((a) => {
      if (a.preview && a.preview.startsWith("blob:"))
        URL.revokeObjectURL(a.preview);
    });
    state.attachments = edit.previousAttachments || [];
    state.editingMessage = null;
    $("editModeBar").hidden = true;
    $("promptInput").value = edit.previousText || "";
    autoGrow();
    renderAttachments();
    saveDraft();
  }
  const TEST_MODELS = [
    { id: "__kernelai_test_qwen__", name: "Qwen" },
    { id: "__kernelai_test_tema_q__", name: "Tema Q" },
  ];
  function modelChoices() {
    const installed = state.models.filter((model) => model.installed);
    return !installed.length &&
      state.developerSettings.mock_model_picker === true
      ? TEST_MODELS
      : installed;
  }
  function selectedModelForGeneration() {
    const id = $("modelSelect").value;
    return TEST_MODELS.some((model) => model.id === id) ? "" : id;
  }
  /* put a chat's own model into the picker; if it is gone (deleted) or unknown, fall back to the default one */
  function setModelSelect(id: string | undefined) {
    const select = $("modelSelect");
    const normalize = (value: string) => value.toLowerCase().replace(/:latest$/, "");
    const selected = id && [...select.options].find((o) => normalize(o.value) === normalize(id));
    setSelection(select, selected ? selected.value : select.options[1]?.value || "");
  }
  function updateModelTrigger() {
    const select = $("modelSelect"),
      trigger = $("modelTrigger");
    const empty = !modelChoices().length;
    trigger.classList.toggle("is-empty", empty);
    const label = document.createElement("span");
    label.className = "cs-label";
    label.textContent = empty
      ? tr("＋ Добавить модель")
      : select.selectedOptions[0]?.textContent || tr("Выбрать модель");
    trigger.replaceChildren(label);
    if (!empty && select.value) {
      const dot = document.createElement("i"),
        level = document.createElement("span");
      dot.setAttribute("aria-hidden", "true");
      level.textContent =
        ($("settingThinking") as HTMLSelectElement).selectedOptions[0]
          ?.textContent || "";
      trigger.append(dot, level);
    }
  }
  function closeChatOptions() {
    const panel = $("chatOptions");
    if (floating && panel.contains(floating.anchor)) closeFloating();
    panel.hidden = true;
    $("modelTrigger").setAttribute("aria-expanded", "false");
  }
  function syncModelSelect() {
    const select = $("modelSelect");
    const previous = select.value;
    const choices = modelChoices();
    if (!choices.length) {
      select.replaceChildren();
      closeChatOptions();
      updateModelTrigger();
      return;
    }
    select.innerHTML = "";
    const placeholder = new Option(
      lang === "en" ? "Choose model" : "Выбрать модель",
      "",
    );
    placeholder.disabled = true;
    select.append(placeholder);
    choices.forEach((m) => {
      const o = document.createElement("option");
      o.value = m.id;
      o.textContent = m.name;
      select.append(o);
    });
    setModelSelect(
      previous || state.chats.find((c) => c.id === state.chatId)?.model || state.settings.model,
    );
  }
  const modelsRoot = createRoot($("modelGrid"));
  function renderModels() {
    const info = state.bootstrap?.model_catalog;
    const action = async (m: Model) => {
      if (m.installed) {
        if (
          !(await uiConfirm({
            title: tr("Удалить модель?"),
            message: tr("{name} будет удалена с компьютера.", { name: m.name }),
            confirmText: tr("Удалить"),
            danger: true,
          }))
        )
          return;
        try {
          const r = await api().delete_model(m.installed_id || m.id);
          if (!r || !r.ok)
            toast(
              (r && r.error) ||
                tr("Не удалось выполнить действие: {e}", {
                  e: tr("Удаление модели"),
                }),
            );
          else {
            state.models = r.models;
            syncModelSelect();
            renderModels();
            toast(tr("Модель удалена"));
          }
        } catch (e) {
          toast(
            tr("Не удалось выполнить действие: {e}", {
              e: errorMessage(e),
            }),
          );
        }
      } else await pullModelFlow(m.id);
    };
    flushSync(() =>
      modelsRoot.render(
        state.models.length ? (
          <ModelGrid
            models={state.models}
            pending={state.modelPullId}
            tr={tr}
            action={action}
            cancel={cancelModelPull}
          />
        ) : (
          <div className="empty-state">
            {tr("Модели не найдены.")}
            <br />
            <br />
            {info?.error ||
              tr("Проверьте наличие models.json рядом с main.py.")}
            <br />
            <small>
              {tr("Путь каталога: {path}", {
                path: info?.path || tr("не определён"),
              })}
            </small>
          </div>
        ),
      ),
    );
  }
  function isOpenChat(chat: Chat) {
    return state.currentView === "chat" && chat.id === state.chatId;
  }
  function renderSidebarChats() {
    const list = $("sidebarChatList");
    if (!list) return;
    const chats = [...state.chats].sort(
      (a, b) => (b.updated || 0) - (a.updated || 0),
    );
    list.innerHTML = "";
    if (!chats.length) {
      const e = document.createElement("div");
      e.className = "sidebar-empty";
      e.textContent = tr("Здесь появятся ваши разговоры");
      list.append(e);
      return;
    }
    chats.slice(0, SIDEBAR_CHAT_LIMIT).forEach((chat) => {
      const name = chat.title || tr("Новый чат");
      const row = document.createElement("div");
      row.className = "sidebar-chat-row";
      const item = makeButton();
      item.className = "sidebar-chat" + (isOpenChat(chat) ? " active" : "");
      item.type = "button";
      item.dataset.tip = name;
      item.dataset.tipAlways = "";
      item.dataset.tipOverflow = "";
      const title = document.createElement("span");
      title.className = "sidebar-chat-title";
      title.textContent = name;
      item.append(title);
      item.onclick = () => openChat(chat);
      const dots = makeButton();
      dots.type = "button";
      dots.className = "chat-dots";
      dots.dataset.tip = tr("Действия");
      dots.dataset.tipAlways = "";
      dots.setAttribute(
        "aria-label",
        tr("Действия с чатом «{title}»", { title: name }),
      );
      dots.setAttribute("aria-haspopup", "menu");
      dots.textContent = "•••";
      dots.onclick = (e) => {
        e.stopPropagation();
        openChatMenu(dots, chat);
      };
      row.append(item, dots);
      list.append(row);
    });
    if (chats.length > SIDEBAR_CHAT_LIMIT) {
      const more = makeButton();
      more.type = "button";
      more.className = "sidebar-more";
      more.textContent = tr("Открыть всю историю");
      more.onclick = () => setView("history");
      list.append(more);
    }
  }
  function renderHistory() {
    historyRoot.render(
      <History chats={state.chats.slice()} open={openChat} menu={openChatMenu} remove={deleteChats} />,
    );
  }
  async function exportChat(chat: Chat) {
    try {
      const r = await api().export_chat(chat.id);
      if (r.ok) downloadText(r.text, (r.filename || "chat") + ".md");
      else toast(trb(r.error) || tr("Не удалось выполнить действие: {e}", { e: "export" }));
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  }
  function downloadText(text: string, name: string) {
    const a = document.createElement("a"),
      url = URL.createObjectURL(
        new Blob([text], { type: "text/markdown;charset=utf-8" }),
      );
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function openChat(chat: Chat | null) {
    if (state.sendPending) return false;
    if (state.fileReadPending) {
      toast(tr("Дождитесь обработки вложений."));
      return false;
    }
    return setView("chat", () => {
      flushComposerSwap();
      cancelMessageEdit();
      saveDraft();
      stashAttachments();
      loadChat(chat);
      renderSidebarChats();
    }, false);
  }
  function loadChat(chat: Chat | null) {
    const id = chat?.id ?? null;
    const key = id ?? "new";
    state.chatId = id;
    state.attachments = state.attachmentDrafts.get(key) || [];
    state.attachmentDrafts.delete(key);
    state.history = structuredClone(chat?.messages ?? []);
    setModelSelect(chat?.model || state.settings.model);
    applyChatOptions(chat);
    renderWelcome();
    deferComposerSwap(() => {
      renderAttachments();
      restoreDraft(id);
    });
    setSendState(viewingGeneration());
  }
  /* ---------- shared helper: range slider with a filled track (the fill width is the --fill custom property) ---------- */
  function paintRange(input: HTMLInputElement) {
    const min = Number(input.min || 0),
      max = Number(input.max || 100),
      v = Number(input.value);
    const ratio =
      max > min ? Math.min(1, Math.max(0, (v - min) / (max - min))) : 0;
    /* the 14px thumb never reaches the track ends, so the fill is measured between thumb centres */
    input.style.setProperty(
      "--fill",
      "calc(7px + (100% - 14px) * " + ratio + ")",
    );
  }
  document
    .querySelectorAll<HTMLInputElement>('input[type="range"]')
    .forEach((r) => {
      paintRange(r);
      r.addEventListener("input", () => paintRange(r));
    });
  /* ---------- shared helper: custom +/- arrows for number fields (the native spin buttons are hidden in CSS) ---------- */
  function enhanceNumberInput(input: HTMLInputElement) {
    if (input.closest(".num-field")) return;
    const wrap = document.createElement("span");
    wrap.className = "num-field";
    input.before(wrap);
    wrap.append(input);
    const steps = document.createElement("span");
    steps.className = "num-steps";
    const mk = (dir: string) => {
      const b = makeButton();
      b.type = "button";
      b.className = "num-step " + dir;
      b.tabIndex = -1;
      b.setAttribute("aria-hidden", "true");
      b.innerHTML =
        '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5l4-4 4 4"/></svg>';
      return b;
    };
    const up = mk("up"),
      down = mk("down");
    steps.append(up, down);
    wrap.append(steps);
    const sync = () => {
      const v = parseFloat(input.value),
        min = input.min !== "" ? parseFloat(input.min) : -Infinity,
        max = input.max !== "" ? parseFloat(input.max) : Infinity;
      up.disabled = input.disabled || (!isNaN(v) && v >= max);
      down.disabled = input.disabled || (!isNaN(v) && v <= min);
    };
    const bump = (dir: string) => {
      try {
        dir === "up" ? input.stepUp() : input.stepDown();
      } catch (e) {
        return;
      }
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      sync();
    };
    (
      [
        [up, "up"],
        [down, "down"],
      ] as const
    ).forEach(([b, dir]) => {
      let t1 = 0,
        t2 = 0;
      const stop = () => {
        clearTimeout(t1);
        clearInterval(t2);
      };
      b.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        bump(dir);
        t1 = window.setTimeout(() => {
          t2 = window.setInterval(() => bump(dir), 70);
        }, 380);
      }); // hold to repeat
      ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
        b.addEventListener(ev, stop),
      );
    });
    input.addEventListener("input", sync);
    input.addEventListener("change", sync);
    sync();
  }

  /* ---------- shared helper: button with a spinning icon while an async task runs ---------- */

  async function runWithSpinner(btn: HTMLElement, task: () => Promise<void>) {
    if (!btn || btn.getAttribute("aria-busy") === "true") return;
    const ico = btn.querySelector(".spin-ico"),
      still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    btn.style.minWidth = btn.offsetWidth + "px"; // the button keeps its width, so its neighbours do not move
    btn.setAttribute("aria-busy", "true");
    btn.classList.add("is-loading");
    try {
      return await task();
    } finally {
      await new Promise<void>((res) => {
        if (!ico || still) return res();
        const done = () => {
          ico.removeEventListener("animationiteration", done);
          res();
        };
        ico.addEventListener("animationiteration", done);
        window.setTimeout(done, 2000);
      });
      btn.classList.remove("is-loading");
      btn.removeAttribute("aria-busy");
      window.setTimeout(() => {
        btn.style.minWidth = "";
      }, 340);
    }
  }
  /* ---------- shared helpers: file sizes, tooltip data ---------- */
  function formatBytes(n: number) {
    const u = lang === "en" ? ["B", "KB", "MB", "GB"] : ["Б", "КБ", "МБ", "ГБ"];
    let i = 0,
      v = Math.max(0, Number(n) || 0);
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i++;
    }
    let s =
      i === 0 || v >= 10
        ? String(Math.round(v))
        : v.toFixed(1).replace(/\.0$/, "");
    if (lang !== "en") s = s.replace(".", ",");
    return s + " " + u[i];
  }
  /* size of an attachment in bytes: images/files are kept as base64 (3 bytes per 4 characters), restored text files as plain text */
  function attachmentBytes(a: Attachment) {
    if (a.data) {
      const d = String(a.data);
      return (
        Math.floor((d.length * 3) / 4) -
        (d.endsWith("==") ? 2 : d.endsWith("=") ? 1 : 0)
      );
    }
    if (a.text !== undefined) return new Blob([a.text]).size;
    return 0;
  }
  /* turn any element into a custom-tooltip target: opts.sub = second line, opts.pos = top | bottom | right */
  function setTip(el: HTMLElement, text: string, opts: TipOptions = {}) {
    el.dataset.tip = text;
    el.dataset.tipAlways = "";
    if (opts.pos) el.dataset.tipPos = opts.pos;
    if (opts.sub) el.dataset.tipSub = opts.sub;
    else delete el.dataset.tipSub;
  }
  function renderAttachments() {
    const box = $("attachments");
    box.innerHTML = "";
    state.attachments.forEach((a, i) => {
      const chip = document.createElement("div");
      chip.className =
        "attachment-chip " + (a.preview ? "is-image" : "is-file");
      setTip(chip, a.name, {
        sub: formatBytes(attachmentBytes(a)),
        pos: "top",
      });
      if (a.preview) {
        const open = makeButton();
        open.type = "button";
        open.className = "attachment-open";
        open.setAttribute(
          "aria-label",
          tr("Открыть изображение") + ": " + a.name,
        );
        const img = document.createElement("img");
        img.src = a.preview;
        img.alt = a.name;
        img.draggable = false;
        open.append(img);
        open.onclick = () => openImageViewer(required(a.preview), a.name);
        chip.append(open);
      } else {
        const ico = document.createElement("span");
        ico.className = "attachment-ico";
        ico.innerHTML = ICON_FILE;
        const nm = document.createElement("span");
        nm.className = "attachment-name";
        nm.textContent = a.name;
        chip.append(ico, nm);
      }
      const rm = makeButton();
      rm.type = "button";
      rm.className = "attachment-remove";
      rm.setAttribute("aria-label", tr("Убрать {name}", { name: a.name }));
      rm.innerHTML = ICON_X;
      rm.onclick = () => {
        if (a.preview) URL.revokeObjectURL(a.preview);
        state.attachments.splice(i, 1);
        renderAttachments();
      };
      chip.append(rm);
      box.append(chip);
    });
  }
  function readFile(file: File) {
    return new Promise<Attachment>((resolve, reject) => {
      const reader = new FileReader(),
        isImage =
          file.type.startsWith("image/") ||
          /\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);
      reader.onload = () =>
        resolve({
          name: file.name,
          kind: isImage ? "image" : "text",
          data: String(reader.result).split(",")[1],
          preview: isImage ? URL.createObjectURL(file) : null,
        });
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  function openAttachmentMenu(
    anchor: HTMLElement,
    fileInput = $("fileInput"),
    details?: string,
  ) {
    if (fileInput === $("fileInput") && state.fileReadPending) {
      toast(tr("Дождитесь обработки вложений."));
      return;
    }
    if (floating && floating.anchor === anchor) {
      closeFloating();
      anchor.setAttribute("aria-expanded", "false");
      return;
    }
    const menu = document.createElement("div");
    menu.className = "float-menu attachment-menu";
    menu.setAttribute("role", "menu");
    const head = document.createElement("div");
    head.className = "attachment-menu-head";
    const title = document.createElement("b");
    title.textContent = tr("Прикрепить файл");
    const subtitle = document.createElement("span");
    subtitle.textContent = details || tr("Выберите тип файла");
    head.append(title, subtitle);
    menu.append(head);
    const types = [
      {
        title: "Изображения",
        detail: "Фотографии и другие картинки",
        accept: "image/*",
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/></svg>',
      },
      {
        title: "PDF-документ",
        detail: "Документы PDF",
        accept: ".pdf,application/pdf",
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 16h2a1.5 1.5 0 0 0 0-3H8v5m6-5v5m0-5h1a2.5 2.5 0 0 1 0 5h-1"/></svg>',
      },
      {
        title: "Документ Word",
        detail: "Файлы DOCX",
        accept:
          ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13l1.2 5 1.8-4 1.8 4 1.2-5"/></svg>',
      },
      {
        title: "Текст и код",
        detail: "TXT, CSV, JSON и исходный код",
        accept:
            ".txt,.md,.csv,.log,.json,.xml,.yaml,.yml,.toml,.ini,.sql,.html,.css,.js,.ts,.jsx,.tsx,.py,.sh,.bat",
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-10-2 12"/></svg>',
      },
      {
        title: "Все файлы",
        detail: "Любой формат файла",
        accept: "*/*",
        icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg>',
      },
    ];
    types.forEach((type) => {
      const item = makeButton();
      item.type = "button";
      item.className = "attachment-type";
      item.setAttribute("role", "menuitem");
      const icon = document.createElement("span");
      icon.className = "attachment-type-icon";
      icon.innerHTML = type.icon;
      const copy = document.createElement("span");
      copy.className = "attachment-type-copy";
      const label = document.createElement("b");
      label.textContent = tr(type.title);
      const detail = document.createElement("small");
      detail.textContent = tr(type.detail);
      copy.append(label, detail);
      item.append(icon, copy);
      item.onclick = () => {
        closeFloating();
        fileInput.accept = type.accept;
        fileInput.click();
        anchor.focus({ preventScroll: true });
      };
      menu.append(item);
    });
    menuKeys(menu);
    openFloating(anchor, menu, {
      side: "above",
      rect: required(anchor.closest(".composer")).getBoundingClientRect(),
      onClose: () => anchor.setAttribute("aria-expanded", "false"),
    });
    anchor.setAttribute("aria-expanded", "true");
    const first = menu.querySelector<HTMLElement>(".attachment-type");
    if (first) first.focus({ preventScroll: true });
  }
  async function send() {
    if (state.fileReadPending) {
      toast(tr("Дождитесь обработки вложений."));
      return;
    }
    if (state.generating) {
      if (!viewingGeneration()) {
        toast(tr("Идёт генерация в другом чате. Дождитесь её завершения."));
        return;
      }
      if (state.taskId) await api().stop_generation(state.taskId);
      return;
    }
    /* closed synchronously, before the first await: a double click / repeated Enter cannot start a second request */
    if (state.sendPending) return;
    const promptValue = $("promptInput").value,
      draftOwner = state.chatId,
      editing = state.editingMessage;
    const text = promptValue.trim();
    if (!text && !state.attachments.length) return;
    if (
      editing &&
      (editing.chatId !== state.chatId ||
        editing.index < 0 ||
        editing.index >= state.history.length)
    ) {
      cancelMessageEdit();
      toast(tr("Не удалось применить изменение. Исходный чат восстановлен."));
      return;
    }
    const model = selectedModelForGeneration();
    if (!model && !state.developerSettings.mock_mode) {
      toast(tr("Сначала установите или выберите модель."));
      setView("models");
      return;
    }
    const historyForSend = editing
      ? state.history.slice(0, editing.index)
      : state.history;
    state.sendPending = true;
    state.earlyEvents = [];
    const attach = state.attachments;
    state.attachmentDrafts.delete(draftOwner || "new");
    state.attachments = [];
    state.pendingAttachments = attach;
    renderAttachments();
    let r: Awaited<ReturnType<typeof sendMessage>> | null = null,
      failure = "";
    try {
      r = await sendMessage({
        generation_options: currentChatOptions(),
        picker_model: $("modelSelect").value,
        model,
        content: text,
        attachments: attach,
        history: historyForSend,
        replace_branch: !!editing,
        chat_id: state.chatId,
      });
    } catch (e) {
      failure = errorMessage(e);
    }
    if (!r || !r.ok) {
      /* both a negative answer and an exception bring the files back (together with anything attached meanwhile) */
      state.sendPending = false;
      state.pendingAttachments = [];
      state.earlyEvents = [];
      state.attachments = attach.concat(state.attachments);
      renderAttachments();
      toast((r && r.error) || failure || tr("Не удалось отправить сообщение."));
      return;
    }
    state.pendingAttachments = [];
    attach.forEach((a) => {
      if (a.preview && a.preview.startsWith("blob:"))
        URL.revokeObjectURL(a.preview);
    });
    if (editing) {
      state.history = historyForSend;
      state.editingMessage = null;
      $("editModeBar").hidden = true;
      state.attachments = editing.previousAttachments || [];
      $("promptInput").value = editing.previousText || "";
      autoGrow();
      renderAttachments();
      renderWelcome();
    }
    beginGeneration(r);
    state.lastUserText = text;
    if (!editing)
      try {
        localStorage.removeItem(draftKey(draftOwner));
      } catch (e) {}
    if (!editing && $("promptInput").value === promptValue) {
      $("promptInput").value = "";
      saveDraft();
    } else saveDraft();
    autoGrow();
    renderSidebarChats();
    state.history.push(r.user_message);
    renderWelcome();
    setSendState(true);
    state.sendPending = false;
    flushEarlyEvents();
  }
  async function regenerate(index: number, style: string, hint: string) {
    if (state.sendPending) return;
    if (state.generating) {
      toast(tr("Идёт генерация. Дождитесь её завершения."));
      return;
    }
    const assistant = state.history[index];
    if (!assistant || assistant.role !== "assistant") return;
    /* nothing is removed from the screen until the backend has accepted the request, so a failure needs no restore */
    const history = state.history.slice(0, index);
    const lastUser = [...history].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    state.sendPending = true;
    state.earlyEvents = [];
    let r: Awaited<ReturnType<typeof sendMessage>> | null = null,
      failure = "";
    try {
      r = await sendMessage({
        generation_options: currentChatOptions(),
        picker_model: $("modelSelect").value,
        model: selectedModelForGeneration(),
        regenerate_style: style,
        regenerate_hint: hint,
        content: lastUser.content || "",
        attachments: attachmentsFromMessage(lastUser),
        history: history.slice(0, -1),
        replace_branch: true,
        chat_id: state.chatId,
      });
    } catch (e) {
      failure = errorMessage(e);
    }
    if (!r || !r.ok) {
      state.sendPending = false;
      state.earlyEvents = [];
      toast(
        (r && r.error) ||
          failure ||
          tr("Не удалось повторить ответ. Прежний ответ сохранён."),
      );
      return;
    }
    state.history = history;
    beginGeneration(r);
    renderWelcome();
    setSendState(true);
    state.sendPending = false;
    flushEarlyEvents();
  }
  /* events can arrive before send_message() has returned the task id: keep them and replay afterwards */
  function flushEarlyEvents() {
    const queue = state.earlyEvents || [];
    state.earlyEvents = [];
    queue.forEach(([t, d]) => handleChatEvent(t, d));
  }
  let streamFrame = 0;
  function handleChatEvent(type: string, detail: ChatEvent) {
    if (!detail) return;
    if (state.sendPending) {
      state.earlyEvents.push([type, detail]);
      return;
    }
    if (detail.task_id !== state.taskId) return;
    /* the screen is touched only while the generating chat is the one on screen; the data itself is kept in state */
    const live = viewingGeneration();
    if (type === "chat_chunk") {
      state.liveRaw = (state.liveRaw || "") + detail.text;
      if (live && !streamFrame)
        streamFrame = requestAnimationFrame(() => {
          streamFrame = 0;
          if (state.taskId !== detail.task_id || !viewingGeneration()) return;
          const scroll = $("chatScroll"),
            follow =
              scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48;
          renderConversation();
          if (follow) scroll.scrollTop = scroll.scrollHeight;
        });
    }
    if (type === "chat_stage" && detail.reset_answer) state.liveRaw = "";
    if (type === "chat_stage" && live && !state.liveRaw) {
      renderConversation(trb(detail.stage) + "…");
    }
    if (type === "chat_done" || type === "chat_error") {
      cancelAnimationFrame(streamFrame);
      streamFrame = 0;
    }
    if (type === "chat_done") {
      const viewing = viewingGeneration();
      const answer = detail.answer || state.liveRaw || "";
      finishGeneration();
      if (detail.chat_deleted) {
        /* the chat was deleted while the model was answering: nothing was saved */
        if (viewing) {
          state.chatId = null;
          state.history = [];
          renderWelcome();
        }
      } else {
        if (detail.chat_id && viewing) state.chatId = detail.chat_id;
        if (viewing) {
          if (detail.branch_preserved) {
            const saved = state.chats.find((c) => c.id === state.chatId);
            if (saved) state.history = structuredClone(saved.messages);
          } else if (!detail.stopped || answer) {
            const {elapsed, context_tokens, context_limit, truncated, history_trimmed, context_exact} = detail;
            state.history.push({ role: "assistant", content: answer, elapsed, context_tokens, context_limit,
              truncated, history_trimmed, context_exact });
          }
          state.lastAnswer = state.history.at(-1)?.content || "";
          renderConversation();
        }
        if (detail.save_error)
          toast(
            tr("Ответ получен, но не сохранён: {e}", { e: detail.save_error }),
          );
      }
      setSendState(false);
      if (viewing) $("chatScroll").scrollTop = $("chatScroll").scrollHeight;
      renderSidebarChats();
    }
    if (type === "chat_error") {
      finishGeneration();
      const saved = state.chats.find((c) => c.id === detail.chat_id);
      if (saved && state.chatId === saved.id) {
        state.history = structuredClone(saved.messages);
        renderWelcome();
      } else if (live)
        renderConversation("", tr("Ошибка: {e}", { e: trb(detail.error) }));
      setSendState(false);
      toast(detail.error || "");
    }
  }
  function autoGrow() {
    const t = $("promptInput");
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, 160) + "px";
  }
  let metricsPending = false;
  async function refreshMetrics() {
    if (!monitoringOn() || metricsPending) return;
    metricsPending = true;
    try {
      const metrics = await api().get_metrics();
      for (const [key, label, bar] of METRIC_CARDS) {
        const value = metrics[key] || "—";
        $(label).textContent = value;
        $(bar).style.width =
          Math.min(100, Math.max(0, parseFloat(value) || 0)) + "%";
      }
    } catch (e) {
      /* Monitoring is best-effort. */
    } finally {
      metricsPending = false;
    }
  }
  function applyTheme(theme: string) {
    document.body.classList.toggle("light", theme === "light");
    setSelection($("settingTheme"), theme);
    syncSegmented();
  }
  const settingWrites = new Map<keyof Settings, Promise<void>>(),
    confirmedSettings: Settings = {};
  async function setSetting<K extends keyof Settings>(
    key: K,
    value: Settings[K],
  ) {
    if (!settingWrites.has(key)) confirmedSettings[key] = state.settings[key];
    state.settings[key] = value;
    const write = Promise.resolve(settingWrites.get(key))
      .catch(() => {})
      .then(async () => {
        const r = await api().update_setting(key, value);
        if (!r?.ok) throw Error(r?.error || "storage error");
        confirmedSettings[key] = value;
      });
    settingWrites.set(key, write);
    try {
      await write;
      return true;
    } catch (e) {
      if (settingWrites.get(key) === write) {
        state.settings[key] = confirmedSettings[key];
        setupSettings(false);
        if (key === "language") setLanguage(state.settings.language);
        if (key.startsWith("sidebar_")) {
          initSidebar();
          applySidebarLabels(true);
        }
        if (key === "metrics" || key === "monitoring") applyMonitoring(true);
      }
      toast(
        tr("Не удалось сохранить настройку: {e}", {
          e: errorMessage(e),
        }),
      );
      return false;
    } finally {
      if (settingWrites.get(key) === write) {
        settingWrites.delete(key);
        delete confirmedSettings[key];
      }
    }
  }
  function setupSettings(normalize = true) {
    if (!state.bootstrap) return;
    const s = state.settings;
    appearance.restore(state.bootstrap.appearance, s.theme || "dark");
    setSelection($("settingKeep"), s.keep_alive || "15 минут (по умолчанию)");
    setSelection($("settingLanguage"), s.language || "ru");
    setSelection($("settingThinking"), s.thinking_level || "medium");
    setSelection($("settingDictation"), String(s.dictation_max_seconds || 900));
    $("settingShowThinking").checked = s.show_thinking === true;
    setSelection($("settingPredict"), String(s.num_predict || 4096));
    $("settingSystemPrompt").value = s.system_prompt || "";
    if (normalize)
      applyChatOptions(state.chats.find((c) => c.id === state.chatId));
    setSelection(
      $("settingVoiceQuality"),
      s.voice_quality || "Точнее (small, около 470 МБ)",
    );
    const voiceLang =
      s.voice_lang && ["Русский", "English"].includes(s.voice_lang)
        ? s.voice_lang
        : "Русский";
    setSelection($("settingVoiceLang"), voiceLang);
    if (normalize && s.voice_lang !== voiceLang)
      setSetting("voice_lang", voiceLang);
    $("settingAutoUpdates").checked = s.check_updates !== false;
    $("settingTtsVoice").innerHTML = "";
    (state.bootstrap.tts.voices || []).forEach((v) => {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = v;
      $("settingTtsVoice").append(o);
    });
    setSelection(
      $("settingTtsVoice"),
      s.tts_voice || state.bootstrap.tts.voice,
    );
    $("settingTtsVolume").value = String(ttsVolumePercent());
    paintRange($("settingTtsVolume"));
    $("ttsVolumeValue").value = ttsVolumePercent() + "%";
    document
      .querySelectorAll<HTMLInputElement>("[data-metric]")
      .forEach(
        (c) =>
          (c.checked = (
            s.metrics || ["cpu_load", "gpu_load", "ram", "model"]
          ).includes(required(c.dataset.metric))),
      );
    $("appVersion").textContent = state.bootstrap.app.version;
    updateVoiceReadyText();
  }
  function renderDeveloperSettings() {
    const s = state.developerSettings || {};
    const devEnabled = s.dev_mode_enabled === true;
    $("devModeEnabled").checked = devEnabled;
    $("devSettingsContent").hidden = !devEnabled;
    $("devBadge").hidden = !devEnabled;
    const mockEnabled = s.mock_mode !== false;
    $("devMockMode").checked = mockEnabled;
    $("devMockModelPicker").checked = s.mock_model_picker === true;
    $("devChatSubsettings").inert = !mockEnabled;
    const delay = Number(s.mock_delay_ms);
    const delaySelect = $("devResponseDelay"),
      delayCustom = $("devDelayCustom"),
      delayInput = $("devDelayInput");
    const hasPreset = [...delaySelect.options].some(
      (o) => o.value !== "custom" && Number(o.value) === delay,
    );
    setSelection(delaySelect, hasPreset ? String(delay) : "custom");
    delayInput.value = String(
      Number.isFinite(delay)
        ? Math.max(0, Math.min(60000, Math.round(delay)))
        : 100,
    );
    required(delaySelect.closest<HTMLElement>(".cselect")).hidden = !hasPreset;
    delayCustom.hidden = hasPreset;
    $("devResponseTemplate").value = s.mock_response || "";
    $("devMockFailure").checked = s.mock_failure === true;
    $("devForceOffline").checked = s.force_offline === true;
    $("devInstallTitle").value = s.mock_install_title || "";
    $("devInstallDuration").value = String(
      Math.round((Number(s.mock_install_duration_ms) || 10000) / 1000),
    );
    setSelection(
      $("devInstallOutcome"),
      s.mock_install_outcome === "failure" ? "failure" : "success",
    );
    $("devInstallSuccessTitle").value = s.mock_install_success_title || "";
    $("devInstallFailureTitle").value = s.mock_install_failure_title || "";
    $("devInstallIndeterminate").checked =
      s.mock_install_indeterminate === true;
    syncSegmented(true);
  }
  async function setDeveloperSetting<K extends keyof DeveloperSettings>(
    key: K,
    value: DeveloperSettings[K],
  ) {
    const previous = state.developerSettings[key];
    state.developerSettings[key] = value;
    try {
      const r = await api().update_developer_setting(key, value);
      if (!r || !r.ok) throw new Error((r && r.error) || "storage error");
    } catch (e) {
      state.developerSettings[key] = previous;
      renderDeveloperSettings();
      toast(
        tr("Не удалось сохранить тестовый параметр: {e}", {
          e: errorMessage(e),
        }),
      );
      return false;
    }
    if (key === "force_offline") {
      await refreshConnection();
      try {
        state.models = await api().get_models();
        syncModelSelect();
        renderModels();
      } catch (e) {
        toast(
          tr("Не удалось обновить список моделей: {e}", {
            e: errorMessage(e),
          }),
        );
      }
    }
    return true;
  }
  const { hideTip, showTip } = createTooltips();
  const codeUI: CodeUI = {
    sidebar: {
      uiConfirm,
      showWorkspace: () => switchWorkspace(true),
      isCodeWorkspace: () => codeActive,
      isWorkspaceVisible: () => codeActive && state.currentView === "chat",
      closePopup: closeFloating,
      openPopup(anchor, setPopup) {
        toggleSidebarPopup(anchor, (menu) => {
          flushSync(() => setPopup(menu));
          return () => setPopup(null);
        });
      },
      openTaskMenu(anchor, rename, remove) {
        toggleActionMenu(anchor, [
          menuItem(tr("Переименовать"), ICON_EDIT, "", rename),
          menuItem(tr("Удалить"), ICON_TRASH, "danger", remove),
        ], floating?.menu.contains(anchor) ? { parent: floating, side: "right" } : { align: "right" });
      },
    },
    sidebarSlot: $("codeSidebarSlot"),
    title: $("pageTitle"),
    messageActions: { copy: copyText, speak: speakText, view: openImageViewer },
    openAttachmentMenu,
    showTip,
    hideTip,
    openModels: () => setView("models"),
    openChoices(anchor, items, current, select) {
      openChoiceList(
        anchor,
        items.map(({ value, label }) => ({
          label,
          selected: value === current,
          choose: () => select(value),
        })),
        anchor.closest(".cselect-model") ? { menuClass: "model-menu" } : {},
      );
    },
    openSummary(anchor, current, select) {
      const items = (["files", "changes"] as const).map((name) => {
        const label = name === "files" ? tr("Файлы") : tr("Изменения");
        const item = menuItem(label, name === "files" ? ICON_FILE : ICON_EDIT,
          name === current ? "selected" : "", () => {
            select(name);
            anchor.focus({ preventScroll: true });
          });
        item.dataset.codeTab = name;
        return item;
      });
      toggleActionMenu(anchor, items, { align: "right" });
    },
  };
  const {
    METRIC_CARDS,
    applyMetricCards,
    applyMonitoring,
    applySidebarLabels,
    initSidebar,
    monitoringOn,
    renderSidebar,
    setupSidebarControls,
    toggleSidebarPopup,
  } = createSidebar({
    SIDEBAR_CHAT_LIMIT,
    closeFloating,
    getFloating: () => floating,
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
  });
  function syncSegmented(instant = false) {
    updateModelTrigger();
    document.querySelectorAll<HTMLElement>(".seg").forEach((seg) => {
      const sel = $(required(seg.dataset.for));
      if (!(sel instanceof HTMLSelectElement)) return;
      let thumb = seg.querySelector<HTMLElement>(".seg-thumb");
      if (!thumb) {
        thumb = document.createElement("span");
        thumb.className = "seg-thumb";
        seg.prepend(thumb);
      }
      let active: HTMLButtonElement | null = null;
      for (const b of seg.querySelectorAll("button")) {
        const on = b.dataset.value === sel.value;
        b.classList.toggle("active", on);
        if (on) active = b;
      }
      if (!active || !active.offsetWidth) return;
      const animate = thumb.dataset.placed === "1" && !instant;
      thumb.style.transition = animate ? "" : "none";
      thumb.style.width = active.offsetWidth + "px";
      thumb.style.height = active.offsetHeight + "px";
      thumb.style.transform = `translate(${active.offsetLeft}px,${active.offsetTop}px)`;
      thumb.dataset.placed = "1";
      if (!animate) {
        void thumb.offsetWidth;
        thumb.style.transition = "";
      }
    });
  }
  let updateCheckSequence = 0;
  function clearUpdateStatus() {
    updateCheckSequence++;
    $("updateStatus").textContent = "";
  }
  function showSettingsTab(name: string, target?: Extract<Page, { view: "settings" }>) {
    settingsTab = name;
    if (name === "appearance") appearance.open(target);
    if (name !== "about") clearUpdateStatus();
    document
      .querySelectorAll<HTMLElement>(".settings-tab")
      .forEach((t) => t.classList.toggle("active", t.dataset.tab === name));
    document
      .querySelectorAll<HTMLElement>(".settings-panel")
      .forEach((p) =>
        p.classList.toggle("active", p.id === "settings-" + name),
      );
    syncSegmented(true);
  }
  async function init() {
    try {
      if (!window.pywebview?.api) {
        toast(
          tr("Не найден Python bridge. Запускайте приложение через main.py."),
        );
        return;
      }
      state.bootstrap = await api().bootstrap();
      state.settings = state.bootstrap.settings || {};
      state.developerSettings = state.bootstrap.developer_settings || {
        mock_mode: false,
        mock_failure: false,
        mock_delay_ms: 100,
        mock_response: "",
        force_offline: false,
      };
      state.chats = state.bootstrap.chats || [];
      state.models = state.bootstrap.models || [];
      useLanguage(state.settings.language);
      if (lang === "en") {
        document.documentElement.lang = "en";
        translateDom(document.body);
      }
      syncModelSelect();
      setupSettings();
      renderDeveloperSettings();
      renderWelcome();
      renderModels();
      renderHistory();
      renderSidebarChats();
      initSidebar();
      restoreDraft(null);
      setWindowMaximized(windowMaximized);
      if (!state.models.length && state.bootstrap.model_catalog?.error) {
        toast(
          tr(
            "Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок.",
          ),
        );
        console.error(
          "Kernel AI model catalogue:",
          state.bootstrap.model_catalog,
        );
      }
      if (state.bootstrap.history_error) {
        toast(
          "Файл истории повреждён или недоступен. Запись отключена, чтобы сохранить исходные данные.",
        );
      }
      updateConnection();
      refreshConnection();
      if (!state.connectionPoll)
        state.connectionPoll = window.setInterval(refreshConnection, 4000);
      $("installOllama").hidden = state.bootstrap.ollama.installed;
      if (
        !state.bootstrap.ollama.installed &&
        !state.developerSettings.mock_mode
      ) {
        // A fresh install cannot chat without Ollama: offer it right away
        // instead of hiding the Install button on the Models page. Declining
        // ("Не сейчас") simply closes the dialog for this session.
        void installOllamaFlow();
      }
      applyMonitoring(true);
      applySidebarLabels(true);
      refreshStartupData();
      // Only the last workspace mode is remembered; every launch opens a new chat.
      if (state.settings.last_workspace === "kernel_code") {
        startCodeSessionFresh();
        void switchWorkspace(true, false);
      }
    } catch (e) {
      console.error("Kernel AI startup:", e);
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    } finally {
      document.body.classList.remove("booting");
    }
  }
  window.addEventListener("chat_chunk", (e) =>
    handleChatEvent("chat_chunk", e.detail),
  );
  window.addEventListener("chat_stage", (e) =>
    handleChatEvent("chat_stage", e.detail),
  );
  window.addEventListener("chat_done", (e) =>
    handleChatEvent("chat_done", e.detail),
  );
  window.addEventListener("chat_error", (e) =>
    handleChatEvent("chat_error", e.detail),
  );
  window.addEventListener("history_changed", (e) => {
    state.startupChatsUpdated = true;
    state.chats = e.detail || [];
    if (state.chatId && !state.generating && !state.editingMessage) {
      const c = state.chats.find((x) => x.id === state.chatId);
      if (c) state.history = structuredClone(c.messages || []);
    }
    renderHistory();
    renderSidebarChats();
  });
  function progressDetail(
    d: { speed?: number; eta?: number; done?: number; total?: number } | null | undefined,
  ) {
    if (!d) return "";
    const parts: string[] = [];
    if (
      typeof d.done === "number" &&
      typeof d.total === "number" &&
      d.total > 0 &&
      d.done >= 0
    )
      parts.push(
        tr("{done} из {total}", {
          done: formatBytes(d.done),
          total: formatBytes(d.total),
        }),
      );
    if (typeof d.speed === "number" && d.speed > 0) {
      parts.push(formatSpeed(d.speed));
      if (typeof d.eta === "number" && Number.isFinite(d.eta))
        parts.push(formatEta(d.eta));
    }
    return parts.join(" · ");
  }
  window.addEventListener("model_progress", (e) => {
    const d = e.detail;
    const m = state.models.find((x) => x.id === d.id);
    const name = m ? m.name : d.id;
    taskSet("model:" + d.id, {
      title: () => tr("Загрузка модели {name}", { name }),
      doneTitle: () => tr("Модель {name} установлена", { name }),
      progress: typeof d.progress === "number" ? d.progress : null,
      detail: progressDetail(d),
      state: "run",
    });
  });
  window.addEventListener("model_operation_done", (e) => {
    const d = e.detail;
    state.models = d.models || [];
    if (state.modelPullId === d.id) state.modelPullId = null;
    syncModelSelect();
    renderModels();
    const id = "model:" + d.id;
    if (d.cancelled)
      keepTaskResult(id, "cancelled", { cancelTitle: "Загрузка отменена" });
    else taskEnd(id, !!d.ok, trb(d.error));
  });
  window.addEventListener("voice_install_status", (e) => {
    const raw = (e.detail && e.detail.text) || "";
    const m = raw.match(/(\d{1,3})\s*%/);
    const label = raw.replace(/[:\s]*\d{1,3}\s*%/, "").trim();
    taskSet("whisper", {
      title: () => trb(label) || tr("Установка Whisper…"),
      doneTitle: () => tr("Whisper установлен"),
      progress: m ? Math.min(1, Number(m[1]) / 100) : null,
      detail: progressDetail(e.detail),
      state: "run",
    });
  });
  window.addEventListener("voice_install_done", (e) => {
    const d = e.detail;
    if (d.ok) {
      taskEnd("whisper", true);
      if (state.bootstrap) state.bootstrap.voice.ready = true;
      updateVoiceReadyText();
      toast(tr("Whisper установлен. Нажмите микрофон ещё раз."));
    } else taskEnd("whisper", false, trb(d.error));
  });
  window.addEventListener("tts_install_status", (e) => {
    const d = e.detail;
    taskSet("tts", {
      title: () => trb(d.text) || tr("Устанавливаю голос…"),
      doneTitle: () => tr("Голос установлен"),
      progress: typeof d.progress === "number" ? d.progress : null,
      detail: progressDetail(d),
      state: "run",
    });
  });
  window.addEventListener("tts_install_done", (e) => {
    const d = e.detail;
    if (d.ok) {
      taskEnd("tts", true);
      const txt = state.pendingSpeak;
      state.pendingSpeak = null;
      if (txt) speakText(txt);
    } else {
      taskEnd("tts", false, trb(d.error));
      state.pendingSpeak = null;
    }
  });
  window.addEventListener("setup_status", (e) => {
    const text = (e.detail && e.detail.text) || "";
    const prev = tasks.get("ollama");
    taskSet("ollama", {
      title: () => trb(text),
      doneTitle: () => tr("Ollama установлена"),
      progress:
        /Устанавлива/.test(text) || prev?.state !== "run"
          ? null
          : prev.progress,
      detail: "",
      state: "run",
    });
  });
  window.addEventListener("setup_progress", (e) => {
    const p =
      e.detail && typeof e.detail.progress === "number"
        ? e.detail.progress
        : null;
    const prev = tasks.get("ollama");
    taskSet("ollama", {
      title: prev?.state === "run" ? prev.title : () => tr("Скачиваю Ollama…"),
      doneTitle: () => tr("Ollama установлена"),
      progress: p != null && p > 0 ? p : null,
      detail: progressDetail(e.detail),
      state: "run",
    });
  });
  window.addEventListener("setup_done", async (e) => {
    const d = e.detail;
    if (d.ok) {
      taskEnd("ollama", true);
      if (state.bootstrap)
        state.bootstrap.ollama = { installed: true, running: true };
      $("installOllama").hidden = true;
      updateConnection();
      toast(tr("Ollama установлена"));
      try {
        state.models = await api().get_models();
        syncModelSelect();
        renderModels();
      } catch (_) {}
    } else taskEnd("ollama", false, trb(d.error));
  });
  document
    .querySelectorAll<HTMLElement>(".sidebar-nav [data-view]")
    .forEach((b) => (b.onclick = () => setView(required(b.dataset.view))));
  const navMore = required(document.querySelector<HTMLButtonElement>(".sidebar-nav .nav-more"));
  navMore.onclick = () => {
    const items = sidebarLinks.map(([view, label, icon]) => {
      const current = state.currentView === view;
      const item = menuItem(
        tr(label),
        `<b class="ico" aria-hidden="true">${icon}</b>`,
        current ? "selected" : "",
        () => setView(view),
      );
      if (current) item.setAttribute("aria-current", "page");
      return item;
    });
    toggleActionMenu(navMore, items, { side: "right" });
  };
  $("windowMinimize").onclick = () => api().minimize_window();
  window.addEventListener("window_maximized", (event) =>
    setWindowMaximized(event.detail),
  );
  $("windowMaximize").onclick = toggleWindowSize;
  $("windowClose").onclick = async () => {
    if (await confirmWindowClose()) api().close_window();
  };
  for (const handle of document.querySelectorAll<HTMLElement>("[data-resize]")) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || windowMaximized) return;
      const edge = handle.dataset.resize;
      if (!edge) return;
      e.preventDefault();
      e.stopPropagation();
      void api().start_resize?.(edge);
    });
  }
  for (const region of document.querySelectorAll<HTMLElement>(
    ".topbar .pywebview-drag-region",
  ))
    region.ondblclick = toggleWindowSize;
  $("newChat").onclick = () => openChat(null);
  $("modelSelect").onchange = async () => {
    /* the choice belongs to the open chat and is remembered with it; in a new chat it is saved with the first message */
    const id = $("modelSelect").value;
    const chatId = state.chatId;
    if (id && !TEST_MODELS.some((m) => m.id === id)) void setSetting("model", id);
    if (!chatId || !id) return;
    const c = state.chats.find((x) => x.id === chatId);
    const previous = c ? c.model : undefined;
    if (c) c.model = id;
    let r = null;
    try {
      r = await api().set_chat_model(chatId, id);
    } catch (e) {
      r = { ok: false, error: errorMessage(e) };
    }
    if (!r || !r.ok) {
      /* roll the interface back to the model that is really stored */
      if (c && previous !== undefined) c.model = previous;
      if (previous && state.chatId === chatId) setModelSelect(previous);
      toast((r && r.error) || tr("Не удалось сохранить модель чата."));
    }
  };
  const chatView = $("view-chat");
  chatView.addEventListener("dragover", (e) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  });
  chatView.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files.length) void attachFiles(Array.from(e.dataTransfer.files));
  });
  $("promptInput").addEventListener("paste", (e) => {
    if (e.clipboardData?.files.length) {
      e.preventDefault();
      void attachFiles(Array.from(e.clipboardData.files));
    }
  });
  $("fileInput").onchange = () => attachFiles(Array.from($("fileInput").files || []));
  async function attachFiles(files: File[]) {
    if (state.fileReadPending) {
      $("fileInput").value = "";
      toast(tr("Дождитесь обработки вложений."));
      return;
    }
    const maxBytes = 512 * 1024 * 1024;
    let used = [...state.attachments, ...state.pendingAttachments].reduce(
      (n, a) => n + attachmentBytes(a),
      0,
    );
    state.fileReadPending = 1;
    try {
      for (const f of files) {
        if (f.size > maxBytes) {
          toast(
            tr("Файл «{name}» превышает безопасный предел {size}.", {
              name: f.name,
              size: formatBytes(maxBytes),
            }),
          );
          continue;
        }
        if (used + f.size > maxBytes) {
          toast(
            tr("Общий размер вложений превышает безопасный предел {size}.", {
              size: formatBytes(maxBytes),
            }),
          );
          break;
        }
        try {
          state.attachments.push(await readFile(f));
          used += f.size;
        } catch (err) {
          toast(
            tr("Не удалось прочитать файл: {e}", {
              e: errorMessage(err),
            }),
          );
        }
      }
    } finally {
      state.fileReadPending = 0;
      renderAttachments();
      $("fileInput").value = "";
    }
  };
  $("refreshModels").onclick = () =>
    runWithSpinner($("refreshModels"), async () => {
      try {
        const r = await api().refresh_models();
        state.models = r.models;
        syncModelSelect();
        renderModels();
        if (r && r.error)
          toast(tr("Не удалось выполнить действие: {e}", { e: trb(r.error) }));
        else toast(tr("Обновлён список моделей"));
      } catch (e) {
        toast(
          tr("Не удалось выполнить действие: {e}", {
            e: errorMessage(e),
          }),
        );
      }
    });
  $("installOllama").onclick = () => installOllamaFlow();
  $("customPull").onclick = async () => {
    const id = $("customModelName").value.trim();
    if (!id) return toast(tr("Введите имя модели."));
    await pullModelFlow(id);
  };
  $("chatContextMeter").onclick = () => showTip($("chatContextMeter"));
  $("settingTheme").onchange = () => appearance.choose($("settingTheme").value);
  $("settingKeep").onchange = () =>
    setSetting("keep_alive", $("settingKeep").value);
  function currentChatOptions(): ChatOptions {
    return readOptions($("settingCreativity").value, $("settingContext").value);
  }
  function applyChatOptions(chat: Chat | null = null) {
    const options = chat?.generation_options || (chat ? state.settings : {});
    setSelection(
      $("settingCreativity"),
      options.creativity || "Сбалансированно",
    );
    setSelection(
      $("settingContext"),
      options.context_mode === "max" ? "max" : options.num_ctx_label || "Авто (по умолчанию)",
    );
    syncSegmented(true);
  }
  let chatOptionsWrite = Promise.resolve();
  function saveChatOptions() {
    const id = state.chatId,
      options = currentChatOptions();
    if (!id) return;
    chatOptionsWrite = chatOptionsWrite
      .then(async () => {
        const result = await api().set_chat_options(id, options);
        if (!result?.ok) throw Error(result?.error || "storage error");
        const chat = state.chats.find((c) => c.id === id);
        if (chat) chat.generation_options = options;
      })
      .catch((e) => {
        toast(String(e));
        if (state.chatId === id)
          applyChatOptions(state.chats.find((c) => c.id === id));
      });
  }
  $("settingThinking").onchange = () => {
    setSetting("thinking_level", $("settingThinking").value as Settings["thinking_level"]);
    updateModelTrigger();
  };
  $("settingDictation").onchange = () => setSetting("dictation_max_seconds", Number($("settingDictation").value));
  $("settingShowThinking").onchange = () => setSetting("show_thinking", $("settingShowThinking").checked);
  $("settingPredict").onchange = () => setSetting("num_predict", Number($("settingPredict").value));
  $("settingSystemPrompt").onchange = () => setSetting("system_prompt", $("settingSystemPrompt").value);
  $("settingContext").onchange = saveChatOptions;
  $("settingCreativity").onchange = saveChatOptions;
  $("settingVoiceQuality").onchange = () =>
    setSetting("voice_quality", $("settingVoiceQuality").value);
  $("settingVoiceLang").onchange = () =>
    setSetting("voice_lang", $("settingVoiceLang").value);
  $("settingTtsVoice").onchange = () =>
    setSetting("tts_voice", $("settingTtsVoice").value);
  $("settingTtsVolume").oninput = () => {
    const value = Number($("settingTtsVolume").value);
    $("ttsVolumeValue").value = value + "%";
    for (const audio of playingSpeech) audio.volume = value / 100;
  };
  $("settingTtsVolume").onchange = () =>
    setSetting("tts_volume", Number($("settingTtsVolume").value));
  $("settingAutoUpdates").onchange = () =>
    setSetting("check_updates", $("settingAutoUpdates").checked);
  document.querySelectorAll<HTMLInputElement>("[data-metric]").forEach(
    (c) =>
      (c.onchange = () => {
        const selected = [
          ...document.querySelectorAll<HTMLElement>("[data-metric]:checked"),
        ].map((x) => required(x.dataset.metric));
        setSetting("metrics", selected);
        applyMetricCards(false);
      }),
  );
  $("freeMemory").onclick = async () => {
    try {
      const r = await api().free_memory();
      if (!r || !r.ok) throw new Error((r && r.error) || "unknown error");
      toast(tr("Выгружено моделей: {n}", { n: r.count }));
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  };
  $("checkUpdates").onclick = async () => {
    clearUpdateStatus();
    const request = updateCheckSequence;
    let message;
    try {
      const r = await api().check_updates();
      message = r.ok
        ? r.update
          ? tr(
              "Доступна версия {v}. Установка обновления пока требует отдельной проверки.",
              { v: r.update.version },
            )
          : tr("У вас актуальная версия.")
        : tr("Ошибка: {e}", { e: trb(r.error) });
    } catch (e) {
      message = tr("Не удалось выполнить действие: {e}", {
        e: errorMessage(e),
      });
    }
    if (request === updateCheckSequence)
      $("updateStatus").textContent = message;
  };
  $("copyLog").onclick = async () => {
    try {
      const r = await api().get_log();
      await navigator.clipboard.writeText(r.text);
      toast(tr("Журнал скопирован"));
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  };
  $("openLog").onclick = async () => {
    try {
      const r = await api().open_log_folder();
      if (!r.ok) toast(r.error || "");
    } catch (e) {
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  };
  $("testVoice").onclick = () =>
    speakText(tr("Привет! Это проверка озвучивания Kernel AI."), "testVoice");
  installContextMenu({
    onCopy: () => toast(tr("Скопировано")),
    onError: (msg) => toast(msg),
  });
  $("settingLanguage").onchange = () => {
    const v = $("settingLanguage").value;
    setSetting("language", v);
    setLanguage(v);
    const vl = v === "en" ? "English" : "Русский"; // the voice language follows the app language, not the other way round
    setSelection($("settingVoiceLang"), vl);
    setSetting("voice_lang", vl);
  };
  $("settingMonitoring").onchange = () => {
    setSetting("monitoring", $("settingMonitoring").checked);
    applyMonitoring();
  };
  document.querySelectorAll<HTMLElement>("[data-sidebar-label]").forEach(
    (c) =>
      (c.onchange = () => {
        setSetting(
          "sidebar_labels",
          [
            ...document.querySelectorAll<HTMLElement>(
              "[data-sidebar-label]:checked",
            ),
          ].map((x) => required(x.dataset.sidebarLabel)),
        );
        applySidebarLabels();
      }),
  );
  document
    .querySelectorAll<HTMLInputElement>('input[type="number"]')
    .forEach(enhanceNumberInput);
  $("devModeEnabled").onchange = async () => {
    if (
      await setDeveloperSetting(
        "dev_mode_enabled",
        $("devModeEnabled").checked,
      )
    )
      renderDeveloperSettings();
  };
  $("devMockMode").onchange = async () => {
    if (await setDeveloperSetting("mock_mode", $("devMockMode").checked))
      renderDeveloperSettings();
  };
  $("devResponseDelay").onchange = () => {
    if ($("devResponseDelay").value === "custom") {
      required($("devResponseDelay").closest<HTMLElement>(".cselect")).hidden =
        true;
      $("devDelayCustom").hidden = false;
      $("devDelayInput").focus();
      return;
    }
    $("devDelayCustom").hidden = true;
    required($("devResponseDelay").closest<HTMLElement>(".cselect")).hidden =
      false;
    setDeveloperSetting("mock_delay_ms", Number($("devResponseDelay").value));
  };
  $("devDelayInput").onchange = async () => {
    if ($("devDelayInput").value === "") {
      $("devDelayInput").value = String(
        state.developerSettings.mock_delay_ms ?? 100,
      );
      return;
    }
    const value = Math.max(
      0,
      Math.min(60000, Math.round(Number($("devDelayInput").value))),
    );
    $("devDelayInput").value = String(value);
    await setDeveloperSetting("mock_delay_ms", value);
  };
  $("devDelayInput").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("devDelayInput").blur();
    }
  };
  $("devDelayPresets").onclick = () => {
    const wrap = required(
      $("devResponseDelay").closest<HTMLElement>(".cselect"),
    );
    $("devDelayCustom").hidden = true;
    wrap.hidden = false;
    const button = wrap.querySelector("button");
    if (button) button.click();
  };
  $("devResponseTemplate").onchange = () =>
    setDeveloperSetting("mock_response", $("devResponseTemplate").value);
  $("devMockModelPicker").onchange = async () => {
    const toggle = $("devMockModelPicker");
    toggle.disabled = true;
    try {
      if (await setDeveloperSetting("mock_model_picker", toggle.checked))
        syncModelSelect();
    } finally {
      toggle.disabled = false;
    }
  };
  $("devMockFailure").onchange = () =>
    setDeveloperSetting("mock_failure", $("devMockFailure").checked);
  $("devForceOffline").onchange = () =>
    setDeveloperSetting("force_offline", $("devForceOffline").checked);
  $("devInstallTitle").onchange = () =>
    setDeveloperSetting(
      "mock_install_title",
      $("devInstallTitle").value.trim() || "Загрузка тестового компонента",
    );
  $("devInstallDuration").onchange = () => {
    const seconds = Math.max(
      1,
      Math.min(600, Math.round(Number($("devInstallDuration").value) || 10)),
    );
    $("devInstallDuration").value = String(seconds);
    setDeveloperSetting("mock_install_duration_ms", seconds * 1000);
  };
  $("devInstallOutcome").onchange = () =>
    setDeveloperSetting(
      "mock_install_outcome",
      $("devInstallOutcome").value === "failure" ? "failure" : "success",
    );
  $("devInstallSuccessTitle").onchange = () =>
    setDeveloperSetting(
      "mock_install_success_title",
      $("devInstallSuccessTitle").value.trim() ||
        "Тестовая установка завершена",
    );
  $("devInstallFailureTitle").onchange = () =>
    setDeveloperSetting(
      "mock_install_failure_title",
      $("devInstallFailureTitle").value.trim() || "Ошибка тестовой установки",
    );
  $("devInstallIndeterminate").onchange = () =>
    setDeveloperSetting(
      "mock_install_indeterminate",
      $("devInstallIndeterminate").checked,
    );
  $("devInstallStart").onclick = startDevInstallSimulation;
  $("devInstallStop").onclick = () => stopDevInstallSimulation();
  $("showDevToast").onclick = () =>
    toast($("devToastText").value.trim() || tr("Уведомление"));
  $("cancelMessageEdit").onclick = cancelMessageEdit;
  $("resetDevSettings").onclick = async () => {
    stopDevInstallSimulation();
    try {
      const r = await api().reset_developer_settings();
      if (!r || !r.ok) throw new Error((r && r.error) || "storage error");
      state.developerSettings = r.settings;
      renderDeveloperSettings();
      syncModelSelect();
      await refreshConnection();
      try {
        state.models = await api().get_models();
        syncModelSelect();
        renderModels();
      } catch (e) {
        toast(
          tr("Не удалось обновить список моделей: {e}", {
            e: errorMessage(e),
          }),
        );
      }
      toast(tr("Тестовые параметры сброшены"));
    } catch (e) {
      toast(
        tr("Не удалось сбросить тестовые параметры: {e}", {
          e: errorMessage(e),
        }),
      );
    }
  };
  $("copyDevDiagnostics").onclick = async () => {
    try {
      const report = JSON.stringify(
        await api().get_developer_diagnostics(),
        null,
        2,
      );
      try {
        await navigator.clipboard.writeText(report);
      } catch (_) {
        const field = document.createElement("textarea");
        field.value = report;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.append(field);
        field.select();
        if (!document.execCommand("copy"))
          throw new Error("clipboard unavailable");
        field.remove();
      }
      toast(tr("Диагностика скопирована"));
    } catch (e) {
      toast(
        tr("Не удалось скопировать диагностику: {e}", {
          e: errorMessage(e),
        }),
      );
    }
  };
  document.querySelectorAll<HTMLElement>(".seg button").forEach(
    (b) =>
      (b.onclick = () => {
        const sel = $(required(b.parentElement?.dataset.for));
        if (!(sel instanceof HTMLSelectElement)) return;
        sel.value = required(b.dataset.value);
        sel.dispatchEvent(new Event("change"));
        syncSegmented();
      }),
  );
  document
    .querySelectorAll<HTMLElement>(".settings-tab")
    .forEach(
      (t) => (t.onclick = () => visitPage(() => showSettingsTab(required(t.dataset.tab)))),
    );
  document
    .querySelectorAll<HTMLSelectElement>("select.set-select")
    .forEach((sel) => enhanceSelect(sel));
  enhanceSelect($("modelSelect"), {
    wrapClass: "cselect-model",
    btnClass: "cs-btn model-btn",
    menuClass: "model-menu",
    align: "right",
    model: true,
    footer: {
      label: tr("＋ Добавить модель"),
      action: () => {
        closeChatOptions();
        setView("models");
      },
    },
  });
  $("modelTrigger").onclick = () => {
    if (!modelChoices().length) {
      setView("models");
      return;
    }
    const panel = $("chatOptions"),
      trigger = $("modelTrigger");
    if (!panel.hidden) {
      closeChatOptions();
      return;
    }
    closeFloating();
    panel.hidden = false;
    positionComposerMenu(panel, required(document.querySelector<HTMLElement>("#view-chat .composer")));
    trigger.setAttribute("aria-expanded", "true");
    syncSegmented(true);
    panel.querySelector<HTMLElement>(".cs-btn")?.focus({ preventScroll: true });
  };
  document.addEventListener("pointerdown", (e) => {
    if (
      !$("chatOptions").hidden &&
      !(e.target as Element).closest<HTMLElement>(
        "#chatOptions,#modelTrigger,.float-menu[role=listbox]",
      )
    )
      closeChatOptions();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented && !$("chatOptions").hidden) {
      closeChatOptions();
      $("modelTrigger").focus();
    }
  });
  window.addEventListener("resize", closeChatOptions);
  setupSidebarControls();
  renderHistory();
  if (window.pywebview?.api) init();
  else window.addEventListener("pywebviewready", init, { once: true });
}
