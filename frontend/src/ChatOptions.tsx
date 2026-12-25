export function ChatOptions() {
  return (
    <>
      <div className="float-menu chat-options" id="chatOptions" hidden>
        <label htmlFor="modelSelect">Модель</label>
        <select id="modelSelect" aria-label="Выбрать модель">
          <option>Загрузка моделей…</option>
        </select>
        <label htmlFor="settingThinking">Уровень мышления</label>
        <select
          className="set-select"
          id="settingThinking"
          aria-label="Уровень мышления"
        >
          <option value="low">Низкий</option>
          <option value="medium">Средний</option>
          <option value="high">Высокий</option>
          <option value="max">Максимальный</option>
        </select>
        <small>Настройки текущего чата</small>
      </div>
    </>
  );
}
