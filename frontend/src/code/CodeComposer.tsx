import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button, handleChoiceKeyDown } from "../Button";
import {
  ComposerRow,
  ComposerSubmit,
  positionComposerMenu,
} from "../ChatInput";
import { imageSrc } from "../ChatMessage";
import { tr } from "../i18n";
import type { CodeSession } from "./codeStore";
import type { Level } from "./codeApi";
import { Icon } from "./controls";
import { modelId, modelKey, size, t } from "./helpers";
import "./composer.css";

export function CodeWelcome({ s }: { s: CodeSession }) {
  const options = [
    [
      t("Создать приложение", "Create an app"),
      t("Новый проект с нуля", "New project from scratch"),
      t("Создай новое приложение с нуля: ", "Build a new app from scratch: "),
    ],
    [
      t("Создать сайт", "Build a website"),
      t("Сайты и интерфейсы", "Websites and interfaces"),
      t("Создай веб-сайт: ", "Build a website: "),
    ],
    [
      t("Проверить код", "Review code"),
      t("Ошибки и анализ", "Bugs and analysis"),
      t(
        "Проверь код проекта, найди ошибки и исправь их.",
        "Review the project code, find bugs and fix them.",
      ),
    ],
    [
      t("Доработать проект", "Extend a project"),
      t("Новые функции", "New features"),
      t("Доработай существующий проект: ", "Extend the existing project: "),
    ],
    [
      t("Объяснить код", "Explain code"),
      t("Структура проекта", "Project structure"),
      t(
        "Объясни структуру и работу проекта.",
        "Explain the structure and behavior of this project.",
      ),
    ],
  ] as const;
  return (
    <div id="codeEmpty" className="welcome kc-welcome">
      <div className="welcome-logo kc-hero">
        <Icon name="code" />
      </div>
      <h1>
        Kernel <em>Code</em>
      </h1>
      <p>
        {s.project
          ? t(
              "Выберите быстрый сценарий или опишите новую задачу ниже.",
              "Choose a shortcut or describe a new task below.",
            )
          : t(
              "Откройте папку проекта и опишите задачу. Агент изучит код, внесёт изменения, запустит проверки и отчитается о работе.",
              "Open a project folder and describe the task. The agent will review the code, make changes, run checks and report back.",
            )}
      </p>
      <div className="chat-suggestions kc-suggestions">
        {options.map(([name, description, value]) => (
          <Button
            key={name}
            data-code-prompt={value}
            disabled={s.blocked || s.project?.missing}
            onClick={async () => {
              await s.suggest(value);
              document.getElementById("codeInput")?.focus();
            }}
          >
            <b>{name}</b>
            <small>{description}</small>
          </Button>
        ))}
      </div>
      <Button
        id="codeEmptyOpen"
        className="set-button primary"
        onClick={() => s.selectProject()}
        disabled={s.blocked}
      >
        {t("Открыть папку проекта", "Open project folder")}
      </Button>
    </div>
  );
}

type Props = {
  s: CodeSession;
  drag: boolean;
  foreground: boolean;
  openModels: () => void;
  openAttachmentMenu: (
    anchor: HTMLElement,
    picker: HTMLInputElement,
    details?: string,
  ) => void;
  openImageViewer: (src: string, name: string) => void;
  openChoices: (
    anchor: HTMLElement,
    items: { value: string; label: string }[],
    current: string,
    select: (value: string) => void,
  ) => void;
};

export function CodeComposer({
  s,
  drag,
  foreground,
  openModels,
  openAttachmentMenu,
  openImageViewer,
  openChoices,
}: Props) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const options = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const { text, files } = s.draft;
  const disabled = s.locked || !!s.project?.missing || !!s.approvals.length;
  const hasImages = files.some((f) => f.kind === "image");
  const noVision =
    hasImages &&
    !s.mock &&
    s.capabilities &&
    !s.capabilities.unknown &&
    !s.capabilities.vision;
  const model = s.models.find(
    (m) => modelKey(modelId(m)) === modelKey(s.model),
  );
  const overLimit = text.length > s.limits.text_chars;
  const cannotSend =
    disabled ||
    s.recording ||
    !!s.run ||
    !!noVision ||
    overLimit ||
    (!s.mock && !!s.project && (s.offline || !model || s.refreshing));
  const send = () => {
    if (!cannotSend && (text.trim() || files.length)) void s.send();
  };
  const micActive = s.recording && s.mic.owner === s.owner;
  function composerHint() {
    if (overLimit)
      return (
        t("Сократите запрос", "Shorten your prompt") +
        " · " +
        text.length +
        " / " +
        s.limits.text_chars
      );
    if (noVision)
      return t(
        "Модель не поддерживает изображения",
        "This model does not support images",
      );
    if (micActive)
      return s.mic.transcribing
        ? t("Распознаю речь…", "Transcribing…")
        : t("Идёт запись…", "Recording…");
    if (s.mock)
      return t("Тестовый агент без инструментов", "Test agent without tools");
    if (s.offline)
      return t("Автономный режим разработчика", "Developer offline mode");
    if (!s.models.length)
      return s.refreshing
        ? t("Загрузка моделей…", "Loading models…")
        : t(
            "Установите модель на вкладке «Модели».",
            "Install a model in the Models tab.",
          );
    return model
      ? ""
      : t(
          "Выберите установленную модель Ollama",
          "Choose an installed Ollama model",
        );
  }
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const fitInput = () => {
      el.style.height = "auto";
      el.style.height = Math.min(160, el.scrollHeight) + "px";
    };
    fitInput();
    let width = el.clientWidth;
    const resize = new ResizeObserver(() => {
      if (width === el.clientWidth) return;
      width = el.clientWidth;
      fitInput();
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [text]);
  const levelLabels = {
    low: tr("Низкий"),
    medium: tr("Средний"),
    high: tr("Высокий"),
    max: tr("Максимальный"),
  };
  const empty = !s.models.length && !s.mock && !s.refreshing && !s.offline;
  const modelLabel =
    model?.name ||
    (s.model
      ? s.model + t(" (недоступна)", " (unavailable)")
      : s.mock
        ? t("Имитация", "Mock")
        : s.models.length
          ? tr("Выбрать модель")
          : t("Нет моделей", "No models"));
  const locked = s.blocked || !!s.run || s.refreshing;
  useLayoutEffect(() => {
    if (!foreground) {
      setOptionsOpen(false);
      return;
    }
    const panel = options.current;
    if (!optionsOpen || !panel || !frame.current) return;
    positionComposerMenu(panel, frame.current);
    panel
      .querySelector<HTMLElement>("button:enabled")
      ?.focus({ preventScroll: true });
    const close = () => setOptionsOpen(false);
    const outside = (e: PointerEvent) => {
      if (!(
        e.target instanceof Element &&
        e.target.closest("#codeModelTrigger,.float-menu")
      ))
        close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        close();
        document.getElementById("codeModelTrigger")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", close);
    };
  }, [foreground, optionsOpen]);

  return (
    <div className="composer-area kc-composer-area">
      <div
        ref={frame}
        className={"composer kc-composer" + (drag ? " kc-drag" : "")}
      >
        <div className="attachments" id="codeAttachments">
          {files.map((f, index) => (
            <div
              key={index}
              className={
                "attachment-chip " +
                (f.kind === "image" ? "is-image" : "is-file")
              }
              data-tip={f.name}
              data-tip-always
              data-tip-pos="top"
              data-tip-sub={size(f.size)}
            >
              {f.kind === "image" ? (
                <Button
                  className="attachment-open"
                  aria-label={tr("Открыть изображение") + " " + f.name}
                  onClick={() => openImageViewer(imageSrc(f.data), f.name)}
                >
                  <img alt={f.name} src={imageSrc(f.data)} draggable={false} />
                </Button>
              ) : (
                <>
                  <span className="attachment-ico">
                    <Icon name="file" />
                  </span>
                  <span className="attachment-name">{f.name}</span>
                </>
              )}
              <Button
                className="attachment-remove"
                aria-label={tr("Убрать {name}", { name: f.name })}
                disabled={disabled}
                onClick={() =>
                  s.write({ files: files.filter((_, j) => index !== j) })
                }
              >
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M6 18 18 6" />
                </svg>
              </Button>
            </div>
          ))}
        </div>
        <input
          ref={picker}
          type="file"
          id="codeFileInput"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = "";
            if (files.length) void s.attach(files);
          }}
        />
        <ComposerRow
          attach={{
            id: "codeAttachButton",
            disabled: disabled || s.recording,
            onClick: (e) => {
              if (picker.current)
                openAttachmentMenu(
                  e.currentTarget,
                  picker.current,
                  size(s.limits.attachment_bytes) +
                    " " +
                    t("на файл", "per file") +
                    " · " +
                    size(s.limits.total_attachment_bytes) +
                    " " +
                    t("всего", "total"),
                );
            },
          }}
          textarea={{
            id: "codeInput",
            ref: input,
            value: text,
            disabled,
            "aria-label": t("Задача для агента", "Agent prompt"),
            placeholder: t(
              "Опишите задачу для агента…",
              "Describe a task for the agent…",
            ),
            onChange: (e) => s.write({ text: e.target.value }),
            onPaste: (e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault();
                void s.attach(Array.from(e.clipboardData.files));
              }
            },
          }}
          mic={{
            id: "codeMicButton",
            "aria-pressed": micActive,
            disabled: disabled || s.mic.transcribing,
            onClick: () =>
              window.dispatchEvent(
                new CustomEvent("code-mic", { detail: { owner: s.owner } }),
              ),
          }}
          recording={micActive}
          send={send}
        />
        <ComposerSubmit
          id={s.run ? "codeStop" : "codeSend"}
          stop={!!s.run}
          label={
            s.run
              ? tr("Остановить") + " · " + s.run.task.title
              : tr("Отправить")
          }
          disabled={s.run ? s.run.stopping : cannotSend}
          onClick={s.run ? () => s.stop() : send}
        />
      </div>
      <div className="composer-meta">
        <span
          id="codeModelHint"
          className={overLimit || noVision ? "kc-neg" : ""}
          role="status"
        >
          {composerHint()}
        </span>
        <div className="model-picker">
          <Button
            id="codeModelTrigger"
            className={
              "model-btn composer-model-trigger" +
              (!model && !s.mock ? " is-empty" : "")
            }
            aria-expanded={optionsOpen}
            aria-controls="codeOptions"
            onClick={() =>
              empty ? openModels() : setOptionsOpen((open) => !open)
            }
          >
            <span className="cs-label">
              {empty ? tr("＋ Добавить модель") : modelLabel}
            </span>
            {(s.mock || model) && (
              <>
                <i aria-hidden="true" />
                <span>{levelLabels[s.level]}</span>
              </>
            )}
          </Button>
          {optionsOpen &&
            createPortal(
              <div
                className="float-menu chat-options"
                id="codeOptions"
                ref={options}
                data-no-i18n=""
              >
                <label htmlFor="codeComposerModelSelect">{tr("Модель")}</label>
                <div className="cselect cselect-model">
                  <Button
                    id="codeComposerModelSelect"
                    onKeyDown={handleChoiceKeyDown}
                    className="cs-btn model-btn"
                    aria-haspopup="listbox"
                    aria-expanded="false"
                    disabled={locked || !s.models.length}
                    onClick={(e) =>
                      openChoices(
                        e.currentTarget,
                        s.models.map((m) => ({
                          value: modelId(m),
                          label: m.name,
                        })),
                        model ? modelId(model) : s.model,
                        (id) => s.chooseModel(id),
                      )
                    }
                  >
                    <span className="model-picker-icon">
                      <svg
                        viewBox="0 0 24 24"
                        className="ico"
                        aria-hidden="true"
                      >
                        <path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5" />
                      </svg>
                    </span>
                    <span className="cs-label">{modelLabel}</span>
                  </Button>
                </div>
                <Button className="float-item" id="addCodeModel" onClick={openModels}>
                  {tr("＋ Добавить модель")}
                </Button>
                <Button
                  className="float-item"
                  id="codeModelRefresh"
                  disabled={locked || s.offline}
                  onClick={() => s.refreshModels()}
                >
                  <Icon name="refresh" />
                  {t("Обновить список моделей", "Refresh model list")}
                </Button>
                <label htmlFor="codeThinking">{tr("Уровень мышления")}</label>
                <div className="cselect">
                  <Button
                    id="codeThinking"
                    onKeyDown={handleChoiceKeyDown}
                    className="set-select cs-btn"
                    aria-haspopup="listbox"
                    aria-expanded="false"
                    disabled={locked || (!s.mock && !model)}
                    onClick={(e) =>
                      openChoices(
                        e.currentTarget,
                        Object.entries(levelLabels).map(([value, label]) => ({
                          value,
                          label,
                        })),
                        s.level,
                        (level) => s.chooseLevel(level as Level),
                      )
                    }
                  >
                    <span className="cs-label">{levelLabels[s.level]}</span>
                  </Button>
                </div>
              </div>,
              document.body,
            )}
        </div>
      </div>
    </div>
  );
}
