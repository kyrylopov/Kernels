import { ChatInput } from "./ChatInput";
import { Button, snapshot } from "./Button";
import { SidebarNavigation } from "./Sidebar";
export function preview(
  page: string,
  stage: string,
  l: (s: string) => string,
  clone: (selector: string) => string,
  message: (
    role: "user" | "assistant",
    text: string,
    data?: { files: { name: string }[] },
  ) => { wrap: Element },
) {
  if (page === "top") return clone(".topbar");
  if (page === "chat") {
    const sample =
      stage === "welcome"
        ? clone(".welcome")
        : message("user", l("Привет!|Hello!"), {
            files: [{ name: "example.pdf" }],
          }).wrap.outerHTML +
          message(
            "assistant",
            l("Привет! Чем могу помочь?|Hello! How can I help?"),
          ).wrap.outerHTML;
    return sample + snapshot(<ChatInput />).innerHTML + clone(".model-picker");
  }
  if (page === "sidebar")
    return snapshot(
      <aside className="sidebar">
        <div className="sidebar-chats-heading">
          <span>{l("Ваши чаты|Your chats")}</span>
        </div>
        {[
          "Помоги написать код|Help me write code",
          "Новая беседа|New conversation",
          "Объяснить тему|Explain a topic",
        ].map((t, i) => (
          <Button
            key={t}
            className={"sidebar-chat " + (i === 0 ? "active" : "")}
          >
            <span className="sidebar-chat-title">{l(t)}</span>
          </Button>
        ))}
        {[12, 17, 47].map((n, i) => (
          <div key={n} className="metric-card">
            <div>
              <span>{l(["ЦП|CPU", "ГП|GPU", "ОЗУ|RAM"][i])}</span>
              <b>{n}%</b>
            </div>
            <div className="meter">
              <i style={{ width: n + "%" }} />
            </div>
          </div>
        ))}
        <div className="connection">
          <i className="online" />
          <span>{l("Ollama подключена|Ollama connected")}</span>
        </div>
        <SidebarNavigation />
      </aside>,
    ).innerHTML.replace(
      'class="sidebar">',
      'class="sidebar">' + clone(".brand") + clone(".new-chat"),
    );
  if (page === "menus")
    return snapshot(
      <>
        <div className="tooltip">
          <span className="tip-title">{l("Скопировать|Copy")}</span>
        </div>
        <div className="float-menu">
          <Button className="float-item">{l("Переименовать|Rename")}</Button>
          <Button className="float-item">{l("Скопировать|Copy")}</Button>
        </div>
        <div className="modal">
          <h3>{l("Сохранить изменения?|Save changes?")}</h3>
          <Button className="set-button">{l("Сохранить|Save")}</Button>
        </div>
      </>,
    ).innerHTML;
  return snapshot(
    <>
      <div className="settings-tabs">
        <Button className="settings-tab active">{l("Основные|General")}</Button>
        <Button className="settings-tab">{l("Голос|Voice")}</Button>
      </div>
      <div className="settings-panel active">
        <section className="set-group">
          <div className="set-row">
            <div className="set-text">
              <h4>Kernel AI</h4>
              <p>{l("Настройки приложения|Application settings")}</p>
            </div>
          </div>
          <div className="set-row">
            <Button className="set-button">{l("Проверить|Check")}</Button>
            {[true, false].map((v) => (
              <label key={String(v)} className="switch">
                <input type="checkbox" defaultChecked={v} />
                <span />
              </label>
            ))}
          </div>
          <div className="set-row">
            <Button className="set-select cs-btn">
              {l("Русский|English")} ▾
            </Button>
          </div>
        </section>
      </div>
    </>,
  ).innerHTML;
}
