import { required } from "./dom";
import type { Dialogs, TipOptions } from "./uiTypes";
import type { Result } from "./chatApi";
type Task = {
  id: string;
  state: "run" | "done" | "error" | "cancelled";
  expanded: boolean;
  progress: number | null;
  detail?: string;
  title: () => string;
  doneTitle: () => string;
  ts: number;
  cancelTitle?: string;
  error?: string;
};
import { errorMessage } from "./dom";
import { lang, tr, trb } from "./i18n";
import { state } from "./chatStore";
import { api } from "./chatApi";
import { $ } from "./dom";
export function createInstallations({
  ICON_X,
  renderModels,
  setTip,
  toast,
  uiConfirm,
}: Dialogs & {
  ICON_X: string;
  renderModels(): void;
  setTip(el: HTMLElement, text: string, opts?: TipOptions): void;
}) {
  function sizeMb(n: number) {
    return n + " " + (lang === "en" ? "MB" : "МБ");
  }

  /* ---------- install progress card (top bar) ---------- */
  const tasks = new Map<string, Task>();
  const taskTimers: Record<string, number> = {};
  let progressQueued = false;
  function flushProgress() {
    if (!progressQueued) return;
    renderTasks();
  }
  function taskSet(id: string, patch: Partial<Task>) {
    const updating = tasks.get(id)?.state === "run";
    if (!updating) clearTaskResults();
    const cur = tasks.get(id) || {
      id,
      state: "run",
      expanded: false,
      progress: null,
      title: () => "",
      doneTitle: () => tr("Готово"),
      ts: 0,
    };
    Object.assign(cur, patch, { ts: Date.now() });
    tasks.set(id, cur);
    // Keep progress current for other events, but paint only the latest sample.
    // Starts and terminal states are always rendered immediately.
    if (!updating) renderTasks();
    else if (!progressQueued) {
      progressQueued = true;
      if (document.hidden) queueMicrotask(flushProgress);
      else requestAnimationFrame(flushProgress);
    }
  }
  function discardTask(id: string) {
    clearTimeout(taskTimers[id]);
    delete taskTimers[id];
    tasks.delete(id);
  }
  function clearTaskResults() {
    for (const [id, task] of tasks) if (task.state !== "run") discardTask(id);
  }
  function removeTask(id: string) {
    discardTask(id);
    renderTasks();
  }
  function keepTaskResult(
    id: string,
    state: Task["state"],
    details: Partial<Task>,
  ) {
    const task = tasks.get(id);
    if (!task) return;
    if (task.state !== "run") return;
    clearTaskResults();
    Object.assign(task, details, { state, expanded: false, ts: Date.now() });
    if (state === "cancelled") {
      const resultId = task.id;
      taskTimers[resultId] = window.setTimeout(
        () => removeTask(resultId),
        2400,
      );
    }
    renderTasks();
  }
  function taskEnd(id: string, ok: boolean, error: string | null = null) {
    if (!ok) {
      keepTaskResult(id, "error", {
        error: error || tr("Не удалось установить"),
      });
      return;
    }
    const cur = tasks.get(id);
    if (!cur || cur.state !== "run") return;
    clearTaskResults();
    clearTimeout(taskTimers[id]);
    Object.assign(cur, { state: "done", progress: 1, ts: Date.now() });
    taskTimers[id] = window.setTimeout(() => removeTask(id), 2400);
    renderTasks();
  }
  async function requestInstallation(id: string, start: () => Promise<Result>) {
    try {
      const result = await start();
      if (result?.ok) return true;
      taskEnd(
        id,
        false,
        trb(result?.error) || tr("Не удалось запустить установку."),
      );
    } catch (error) {
      taskEnd(id, false, errorMessage(error));
    }
    return false;
  }
  const ICON_CHEVRON =
    '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  /* the card "opens" when the first task appears and "closes" when the last one is gone (CSS does the animation) */
  let taskCloseTimer = 0;
  function fitCrumbToTask() {
    // the page title never hides: it only shortens (with an ellipsis) if the card needs the room
    const bar = required(document.querySelector<HTMLElement>(".topbar")),
      slot = $("taskSlot");
    if (slot.hidden) return;
    bar.style.setProperty(
      "--task-room",
      Math.max(
        0,
        slot.getBoundingClientRect().left -
          required(bar.querySelector(".crumb")).getBoundingClientRect().left -
          8,
      ) + "px",
    );
  }
  new ResizeObserver(fitCrumbToTask).observe(
    required(document.querySelector(".topbar")),
  );
  function setTaskSlotOpen(open: boolean) {
    const slot = $("taskSlot"),
      bar = required(document.querySelector<HTMLElement>(".topbar"));
    if (slot.classList.contains("is-open") === open) return;
    clearTimeout(taskCloseTimer);
    if (open) {
      if (slot.hidden) {
        slot.hidden = false;
        void slot.offsetWidth;
      } // render the closed state first, so the opening can animate
      fitCrumbToTask();
      bar.classList.add("has-task");
      slot.classList.add("is-open");
    } else if (!slot.hidden) {
      slot.classList.remove("is-open");
      taskCloseTimer = window.setTimeout(() => {
        slot.hidden = true;
        bar.classList.remove("has-task");
      }, 460);
    }
  }
  function updateText(element: HTMLElement, text: string) {
    if (element.textContent !== text) element.textContent = text;
  }
  function updateFill(fill: HTMLElement, progress: number | null) {
    const transform =
      progress === null ? "" : `scaleX(${Math.min(1, Math.max(0, progress))})`;
    if (fill.style.transform !== transform) fill.style.transform = transform;
  }
  let displayedTask: Task | undefined;
  let displayedLanguage = lang;
  function renderTasks() {
    progressQueued = false;
    const list = [...tasks.values()];
    if (!list.length) {
      displayedTask = undefined;
      setTaskSlotOpen(false);
      return;
    }
    const running = list.filter((x) => x.state === "run");
    const results = list.filter(
      (x) => x.state === "error" || x.state === "cancelled",
    );
    const cur = (
      running.length ? running : results.length ? results : list
    ).sort((a, b) => b.ts - a.ts)[0];
    if (
      cur !== displayedTask ||
      cur.state !== "run" ||
      displayedLanguage !== lang
    ) {
      displayedTask = cur;
      displayedLanguage = lang;
      renderTaskControls(cur);
    }
    updateText(
      $("taskTitle"),
      cur.state === "done"
        ? cur.doneTitle()
        : cur.state === "error"
          ? tr("Не удалось установить")
          : cur.state === "cancelled"
            ? tr(cur.cancelTitle || "")
            : cur.title(),
    );
    const pct =
      cur.progress != null
        ? Math.round(Math.max(0, Math.min(1, cur.progress)) * 100) + "%"
        : "";
    const extra = running.length > 1 ? "+" + (running.length - 1) : "";
    updateText(
      $("taskMeta"),
      cur.state === "done"
        ? "✓"
        : cur.state === "error"
          ? "!"
          : [extra, pct].filter(Boolean).join(" · "),
    );
    const detail = cur.state === "run" ? cur.detail || "" : "";
    const detailEl = $("taskDetail");
    updateText(detailEl, detail);
    detailEl.hidden = !detail;
    const fill = $("taskFill");
    required(fill.parentElement).classList.toggle(
      "indeterminate",
      cur.state === "run" && cur.progress == null,
    );
    updateFill(fill, cur.progress);
  }
  function renderTaskControls(cur: Task) {
    const slot = $("taskSlot");
    const failed = cur.state === "error";
    const dismissible = failed;
    const cancel = $("taskCancel");
    if (!cancel.firstElementChild) cancel.innerHTML = ICON_X;
    cancel.hidden =
      !dismissible &&
      (cur.state !== "run" ||
        (!cur.id.startsWith("model:") &&
          !cur.id.startsWith("dev-install-simulation-")));
    const cancelLabel = tr(dismissible ? "Закрыть" : "Отмена");
    cancel.setAttribute("aria-label", cancelLabel);
    setTip(cancel, cancelLabel, { pos: "bottom" });
    cancel.onclick = () => {
      if (dismissible) removeTask(cur.id);
      else if (cur.id.startsWith("model:")) cancelModelPull(cur.id.slice(6));
      else stopDevInstallSimulation();
    };
    const toggle = $("taskDetailsToggle"),
      card = required(slot.querySelector(".task-card")),
      open = failed && !!cur.expanded;
    if (!toggle.firstElementChild) toggle.innerHTML = ICON_CHEVRON;
    toggle.hidden = !failed;
    toggle.setAttribute(
      "aria-label",
      tr(cur.expanded ? "Скрыть подробности" : "Показать подробности"),
    );
    toggle.setAttribute("aria-expanded", String(open));
    $("taskDetailsBody").textContent = failed
      ? [cur.title(), cur.error].filter(Boolean).join("\n")
      : "";
    card.classList.toggle("expanded", open);
    $("taskDetails").setAttribute("aria-hidden", String(!open)); // the details grow out of the card itself (CSS animates the height)
    toggle.onclick = () => {
      cur.expanded = !cur.expanded;
      renderTasks();
    };
    setTaskSlotOpen(true);
    slot.dataset.state = cur.state;
  }
  let developerInstallSimulation: {
    id: string;
    started: number;
    duration: number;
    timer: number;
  } | null = null;
  function setDevInstallButtons(running: boolean) {
    $("devInstallStart").hidden = running;
    $("devInstallStop").hidden = !running;
  }
  function stopDevInstallSimulation() {
    const run = developerInstallSimulation;
    if (!run) return;
    clearInterval(run.timer);
    developerInstallSimulation = null;
    setDevInstallButtons(false);
    keepTaskResult(run.id, "cancelled", {
      cancelTitle: "Имитация установки остановлена",
    });
  }
  function startDevInstallSimulation() {
    if (developerInstallSimulation) return;
    if ([...tasks.values()].some((t) => t.state === "run")) {
      toast(tr("Сначала дождитесь завершения другой задачи."));
      return;
    }
    const settings = state.developerSettings || {};
    const title = String(
      settings.mock_install_title || tr("Загрузка тестового компонента"),
    ).trim();
    const duration = Math.max(
      1000,
      Math.min(600000, Number(settings.mock_install_duration_ms) || 10000),
    );
    const successTitle = String(
      settings.mock_install_success_title || tr("Тестовая установка завершена"),
    );
    const failureTitle = String(
      settings.mock_install_failure_title || tr("Ошибка тестовой установки"),
    );
    const indeterminate = settings.mock_install_indeterminate === true;
    const succeeds = settings.mock_install_outcome !== "failure";
    const run = {
      id: "dev-install-simulation-" + Date.now(),
      started: Date.now(),
      duration,
      timer: 0,
    };
    developerInstallSimulation = run;
    setDevInstallButtons(true);
    const task: Partial<Task> = {
      title: () => title,
      doneTitle: () => successTitle,
      progress: indeterminate ? null : 0,
      state: "run",
    };
    taskSet(run.id, task);
    const update = () => {
      if (developerInstallSimulation !== run) return;
      const progress = Math.min(1, (Date.now() - run.started) / run.duration);
      if (progress >= 1) {
        clearInterval(run.timer);
        developerInstallSimulation = null;
        setDevInstallButtons(false);
        if (succeeds) {
          taskEnd(run.id, true);
          toast(successTitle);
        } else taskEnd(run.id, false, failureTitle);
        return;
      }
      if (!indeterminate) taskSet(run.id, { progress });
    };
    run.timer = window.setInterval(update, indeterminate ? duration : 80);
  }

  /* ---------- install flows: always ask first ---------- */
  function confirmInstall(title: string, message: string, okText?: string) {
    return uiConfirm({
      title,
      message,
      confirmText: okText || tr("Установить"),
      cancelText: tr("Не сейчас"),
    });
  }
  async function installOllamaFlow(skipAsk = false) {
    if (!skipAsk) {
      const ok = await confirmInstall(
        tr("Установить Ollama?"),
        tr(
          "Ollama — это программа, которая запускает нейросети на вашем компьютере; без неё чат не работает. Будет скачана официальная автономная версия (только консольный сервер, без окна и значка в трее) и запущена скрыто. Это может занять несколько минут.",
        ),
      );
      if (!ok) return false;
    }
    taskSet("ollama", {
      title: () => tr("Скачиваю Ollama…"),
      doneTitle: () => tr("Ollama установлена"),
      progress: null,
      state: "run",
    });
    return requestInstallation("ollama", () => api().install_ollama());
  }
  async function pullModelFlow(id: string) {
    if (state.modelPullId) {
      toast(tr("Загрузка другой модели уже выполняется."));
      return;
    }
    const m = state.models.find((x) => x.id === id);
    const name = m ? m.name : id;
    if (!state.bootstrap?.ollama.installed) {
      const go = await confirmInstall(
        tr("Сначала нужна Ollama"),
        tr(
          "Чтобы скачивать модели, нужна Ollama, но она ещё не установлена. Установить Ollama сейчас?",
        ),
        tr("Установить Ollama"),
      );
      if (go) await installOllamaFlow(true);
      return;
    }
    const size = m && m.size ? " (" + m.size + ")" : "";
    const ok = await confirmInstall(
      tr("Установить модель?"),
      tr(
        "Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?",
        { name, size },
      ),
    );
    if (!ok) return;
    state.modelPullId = id;
    renderModels();
    taskSet("model:" + id, {
      title: () => tr("Загрузка модели {name}", { name }),
      doneTitle: () => tr("Модель {name} установлена", { name }),
      progress: null,
      state: "run",
    });
    if (
      !(await requestInstallation("model:" + id, () => api().pull_model(id)))
    ) {
      state.modelPullId = null;
      renderModels();
    }
  }
  async function cancelModelPull(id: string) {
    if (state.modelPullId !== id) return;
    const card = [
      ...document.querySelectorAll<HTMLElement>(".model-card"),
    ].find((el) => el.dataset.modelId === id);
    const button =
      card &&
      card.querySelector<HTMLButtonElement>('[data-action="cancel-pull"]');
    if (button) button.disabled = true;
    try {
      const result = await api().cancel_model_pull(id);
      if (!result || !result.ok) {
        if (button) button.disabled = false;
        toast((result && result.error) || tr("Не удалось отменить загрузку."));
        return;
      }
    } catch (e) {
      if (button) button.disabled = false;
      toast(tr("Не удалось выполнить действие: {e}", { e: errorMessage(e) }));
    }
  }
  async function installWhisperFlow() {
    const base = /base/.test(state.settings.voice_quality || "");
    const ok = await confirmInstall(
      tr("Установить распознавание речи?"),
      tr(
        "Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?",
        { size: sizeMb(base ? 140 : 470) },
      ),
    );
    if (!ok) return;
    taskSet("whisper", {
      title: () => tr("Подготавливаю распознавание речи…"),
      doneTitle: () => tr("Whisper установлен"),
      progress: null,
      state: "run",
    });
    await requestInstallation("whisper", () => api().prepare_voice());
  }
  async function installVoiceFlow(voice: string, text: string) {
    const ok = await confirmInstall(
      tr("Установить голос для озвучивания?"),
      tr(
        "Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?",
        { voice: voice || "" },
      ),
    );
    if (!ok) return;
    state.pendingSpeak = text;
    taskSet("tts", {
      title: () => tr("Устанавливаю голос…"),
      doneTitle: () => tr("Голос установлен"),
      progress: null,
      state: "run",
    });
    if (!(await requestInstallation("tts", () => api().prepare_tts())))
      state.pendingSpeak = null;
  }

  return {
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
  };
}
