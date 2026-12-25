import { ChatInput, type InputActions } from "./ChatInput";
import { Button } from "./Button";
export function Chat({ input }: { input: InputActions }) {
  return (
    <>
      <section className="view active is-empty" id="view-chat">
        <div className="chat-scroll" id="chatScroll">
          <div className="welcome" id="welcome">
            <svg className="welcome-logo" aria-hidden="true">
              <use href="#kernel-logo" />
            </svg>
            <h1>
              О чём поговорим
              <br />
              <em>сегодня?</em>
            </h1>
            <div className="chat-suggestions">
              {[
                "Объясни простыми словами",
                "Помоги с кодом",
                "Составь план",
              ].map((label) => (
                <Button
                  key={label}
                  onClick={(event) => {
                    const draft = document.getElementById(
                      "promptInput",
                    ) as HTMLTextAreaElement;
                    if (!draft.value.trim()) {
                      draft.value = event.currentTarget.textContent + " ";
                      input.change();
                    }
                    draft.focus();
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
          <div className="messages" id="messages"></div>
        </div>
        <div className="composer-area">
          <div className="edit-mode-bar" id="editModeBar" hidden>
            <span>Редактирование сообщения</span>
            <Button type="button" id="cancelMessageEdit">
              Отменить изменение
            </Button>
          </div>
          <ChatInput input={input} />
          <div className="composer-meta">
            <span id="voiceNote" role="status"></span>
            <div className="model-picker" id="modelPicker">
              <Button
                id="modelTrigger"
                className="model-btn composer-model-trigger"
                type="button"
                aria-expanded="false"
                aria-controls="chatOptions"
              ></Button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
