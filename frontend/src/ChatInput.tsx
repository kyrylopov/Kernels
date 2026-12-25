import { useSyncExternalStore, type ComponentProps } from "react";
import { Button } from "./Button";
import { sendControl } from "./chatStore";
import { tr } from "./i18n";
export type InputActions = {
  send: () => void;
  record: () => void;
  change: () => void;
  attach: (button: HTMLButtonElement) => void;
};
export function positionComposerMenu(
  panel: HTMLElement,
  composer: HTMLElement,
) {
  const rect = composer.getBoundingClientRect();
  panel.style.maxHeight = Math.max(0, rect.top - 14) + "px";
  panel.style.left = Math.max(8, rect.right - panel.offsetWidth) + "px";
  panel.style.top = rect.top - panel.offsetHeight - 6 + "px";
}

function SendButton({ send }: Partial<Pick<InputActions, "send">>) {
  const control = useSyncExternalStore(sendControl.subscribe, sendControl.read);
  // A static appearance sample always represents the send action.
  return (
    <ComposerSubmit
      id="sendButton"
      onClick={send}
      stop={!!send && control.stop}
    />
  );
}

export function ComposerSubmit({
  stop,
  label = tr(stop ? "Остановить" : "Отправить"),
  ...props
}: ComponentProps<typeof Button> & { stop: boolean; label?: string }) {
  return (
    <Button
      className={stop ? "send-button stop" : "send-button"}
      data-tip={label}
      data-tip-always=""
      data-tip-pos="top"
      aria-label={label}
      {...props}
    >
      <svg className="ico ico-fill" viewBox="0 0 24 24" aria-hidden="true">
        {stop ? (
          <rect x="6" y="6" width="12" height="12" rx="2.5" />
        ) : (
          <path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z" />
        )}
      </svg>
    </Button>
  );
}
export function ComposerRow({
  attach,
  textarea,
  mic,
  recording = false,
  send,
}: {
  attach: ComponentProps<typeof Button>;
  textarea: ComponentProps<"textarea">;
  mic: ComponentProps<typeof Button>;
  recording?: boolean;
  send?: () => void;
}) {
  const micLabel = tr(recording ? "Остановить" : "Голосовой ввод");
  return (
    <>
      <Button
        className="tool-button"
        data-tip={tr("Прикрепить файлы")}
        data-tip-always
        data-tip-pos="top"
        aria-label={tr("Прикрепить файлы")}
        aria-haspopup="menu"
        aria-expanded="false"
        {...attach}
      >
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
        </svg>
      </Button>
      <textarea
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send?.();
          }
        }}
        rows={1}
        {...textarea}
      ></textarea>
      <Button
        className={"tool-button mic-button" + (recording ? " recording" : "")}
        data-tip={micLabel}
        data-tip-always
        data-tip-pos="top"
        aria-label={micLabel}
        {...mic}
      >
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <path d="M12 19v3" />
        </svg>
      </Button>
    </>
  );
}

export function ChatInput({ input }: { input?: InputActions }) {
  return (
    <div className="composer">
      <div className="attachments" id="attachments"></div>
      {input && (
        <input
          id="fileInput"
          type="file"
          multiple
          hidden
          accept="image/*,.pdf,.docx,.txt,.py,.md,.json,.csv,.log,.html,.css,.js,.ts,.xml,.yaml,.yml,.toml,.ini,.sql,.sh,.bat"
        />
      )}
      <ComposerRow
        attach={{
          id: "attachButton",
          onClick: (e) => input?.attach(e.currentTarget),
        }}
        textarea={{
          id: "promptInput",
          onInput: input?.change,
          placeholder: tr("Напишите сообщение…"),
        }}
        mic={{ id: "micButton", onClick: input?.record }}
        send={input?.send}
      />
      <SendButton send={input?.send} />
    </div>
  );
}
