import { Button } from "./Button";
export function Settings() {
  return (
    <>
      <section className="view" id="view-settings">
        <div className="page-content settings-content">
          <div className="page-heading">
            <div>
              <h1>Настройки</h1>
              <p>Изменения применяются сразу.</p>
            </div>
          </div>
          <div className="settings-layout">
            <nav className="settings-tabs" aria-label="Разделы настроек">
              <Button className="settings-tab active" data-tab="general">
                <span>◐</span>Основные
              </Button>
              <Button
                className="settings-tab"
                type="button"
                data-tab="appearance"
              >
                <span>✦</span>Кастомизация
              </Button>
              <Button className="settings-tab" data-tab="model">
                <span>▤</span>Модель
              </Button>
              <Button className="settings-tab" data-tab="voice">
                <span>♩</span>Голос
              </Button>
              <Button className="settings-tab" data-tab="about">
                <span>↻</span>О приложении
              </Button>
              <Button className="settings-tab" data-tab="developer">
                <span>⌘</span>Для разработчиков
              </Button>
            </nav>
            <div className="settings-panels">
              <div className="settings-panel" id="settings-appearance"></div>

              <div className="settings-panel active" id="settings-general">
                <section className="set-section">
                  <h2>Внешний вид</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Тема</h4>
                        <p>Тёмная или светлая тема приложения.</p>
                      </div>
                      <div className="set-control">
                        <div className="seg" data-for="settingTheme">
                          <Button type="button" data-value="dark">
                            Тёмная
                          </Button>
                          <Button type="button" data-value="light">
                            Светлая
                          </Button>
                        </div>
                        <select id="settingTheme" hidden>
                          <option value="dark">Тёмная</option>
                          <option value="light">Светлая</option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Язык приложения</h4>
                        <p>
                          Язык интерфейса. Язык голосового ввода переключится
                          вместе с ним.
                        </p>
                      </div>
                      <div className="set-control" data-no-i18n>
                        <div className="seg" data-for="settingLanguage">
                          <Button type="button" data-value="ru">
                            Русский
                          </Button>
                          <Button type="button" data-value="en">
                            English
                          </Button>
                        </div>
                        <select id="settingLanguage" hidden>
                          <option value="ru">Русский</option>
                          <option value="en">English</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Боковая панель</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Мониторинг системы</h4>
                        <p>
                          Показывает нагрузку на компьютер в боковой панели. По
                          умолчанию выключен.
                        </p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="settingMonitoring"
                            aria-label="Мониторинг системы"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div
                      className="metric-options is-disabled"
                      id="metricOptions"
                    >
                      <div className="set-row sub">
                        <div className="set-text">
                          <h4>Процессор</h4>
                        </div>
                        <div className="set-control">
                          <label className="switch">
                            <input
                              type="checkbox"
                              data-metric="cpu_load"
                              defaultChecked
                              aria-label="Процессор"
                            />
                            <span></span>
                          </label>
                        </div>
                      </div>
                      <div className="set-row sub">
                        <div className="set-text">
                          <h4>Видеокарта</h4>
                        </div>
                        <div className="set-control">
                          <label className="switch">
                            <input
                              type="checkbox"
                              data-metric="gpu_load"
                              defaultChecked
                              aria-label="Видеокарта"
                            />
                            <span></span>
                          </label>
                        </div>
                      </div>
                      <div className="set-row sub">
                        <div className="set-text">
                          <h4>Оперативная память</h4>
                        </div>
                        <div className="set-control">
                          <label className="switch">
                            <input
                              type="checkbox"
                              data-metric="ram"
                              defaultChecked
                              aria-label="Оперативная память"
                            />
                            <span></span>
                          </label>
                        </div>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Статус Ollama</h4>
                        <p>Индикатор и подпись о том, запущена ли Ollama.</p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            data-sidebar-label="connection"
                            defaultChecked
                            aria-label="Статус Ollama"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div className="metric-options" id="connectionOptions">
                      <div className="set-row sub">
                        <div className="set-text">
                          <h4>Подпись статуса</h4>
                          <p>Текст «Ollama подключена» рядом с индикатором.</p>
                        </div>
                        <div className="set-control">
                          <label className="switch">
                            <input
                              type="checkbox"
                              id="settingConnText"
                              defaultChecked
                              aria-label="Подпись статуса"
                            />
                            <span></span>
                          </label>
                        </div>
                      </div>
                      <div id="connectionPosRow" hidden>
                        <div className="set-row sub">
                          <div className="set-text">
                            <h4>Положение индикатора</h4>
                            <p>
                              В свёрнутой панели индикатор всегда по центру.
                            </p>
                          </div>
                          <div className="set-control">
                            <div className="seg" data-for="settingConnPos">
                              <Button type="button" data-value="left">
                                Слева
                              </Button>
                              <Button type="button" data-value="center">
                                По центру
                              </Button>
                              <Button type="button" data-value="right">
                                Справа
                              </Button>
                            </div>
                            <select id="settingConnPos" hidden>
                              <option value="left">Слева</option>
                              <option value="center">По центру</option>
                              <option value="right">Справа</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <div className="settings-panel" id="settings-model">
                <section className="set-section">
                  <h2>Ответы в чате</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Стиль ответов</h4>
                        <p>Баланс точности и креативности.</p>
                      </div>
                      <div className="set-control">
                        <div className="seg" data-for="settingCreativity">
                          <Button type="button" data-value="Точнее">
                            Точнее
                          </Button>
                          <Button type="button" data-value="Сбалансированно">
                            Баланс
                          </Button>
                          <Button type="button" data-value="Креативнее">
                            Креативнее
                          </Button>
                        </div>
                        <select id="settingCreativity" hidden>
                          <option value="Точнее">Точнее</option>
                          <option value="Сбалансированно">
                            Сбалансированно
                          </option>
                          <option value="Креативнее">Креативнее</option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Длина контекста</h4>
                        <p>
                          Автоматически увеличивается по мере заполнения чата и
                          при загрузке больших файлов.
                        </p>
                      </div>
                      <div className="set-control">
                        <select
                          className="set-select"
                          id="settingContext"
                          aria-label="Длина контекста"
                        >
                          <option value="Авто (по умолчанию)">
                            Авто (по умолчанию)
                          </option>
                          <option value="8 192">8 192</option>
                          <option value="16 384">16 384</option>
                          <option value="32 768">32 768</option>
                          <option value="65 536">65 536</option>
                          <option value="131 072">131 072</option>
                          <option value="262 144">262 144</option>
                          <option value="524 288">524 288</option>
                          <option value="1 048 576">1 048 576 (1M)</option>
                          <option value="max">Максимум модели</option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Показывать рассуждения модели</h4>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="settingShowThinking"
                            aria-label="Показывать рассуждения модели"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Лимит ответа в токенах</h4>
                        <p>
                          Максимальная длина ответа. Модель учитывает этот лимит
                          при генерации.
                        </p>
                      </div>
                      <div className="set-control">
                        <select
                          className="set-select"
                          id="settingPredict"
                          aria-label="Лимит ответа в токенах"
                        >
                          <option value="2048">2 048</option>
                          <option value="4096">4 096</option>
                          <option value="8192">8 192</option>
                          <option value="16384">16 384</option>
                          <option value="32768">32 768</option>
                          <option value="65536">65 536</option>
                        </select>
                      </div>
                    </div>
                    <label className="set-row chat-instructions">
                      <span className="set-text">
                        Системная инструкция для чата
                      </span>
                      <textarea
                        id="settingSystemPrompt"
                        maxLength={16000}
                        rows={3}
                        placeholder="Например, отвечай кратко и приводи примеры"
                      />
                    </label>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Оперативная память</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Держать модель в памяти</h4>
                        <p>
                          Как долго модель остаётся загруженной после ответа.
                        </p>
                      </div>
                      <div className="set-control">
                        <select className="set-select" id="settingKeep">
                          <option value="5 минут">5 минут</option>
                          <option value="15 минут (по умолчанию)">
                            15 минут (по умолчанию)
                          </option>
                          <option value="1 час">1 час</option>
                          <option value="Пока открыта программа">
                            Пока открыта программа
                          </option>
                          <option value="Выгружать сразу после ответа">
                            Выгружать сразу после ответа
                          </option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Освободить память</h4>
                        <p>Выгрузить все загруженные модели прямо сейчас.</p>
                      </div>
                      <div className="set-control">
                        <Button className="set-button" id="freeMemory">
                          Освободить
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <div className="settings-panel" id="settings-voice">
                <section className="set-section">
                  <h2>Голосовой ввод</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Качество распознавания</h4>
                        <p>
                          Whisper распознаёт речь локально на вашем компьютере.
                        </p>
                      </div>
                      <div className="set-control">
                        <select className="set-select" id="settingVoiceQuality">
                          <option value="Точнее (small, около 470 МБ)">
                            Точнее (~470 МБ)
                          </option>
                          <option value="Быстрее (base, около 140 МБ)">
                            Быстрее (~140 МБ)
                          </option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Лимит диктовки</h4>
                      </div>
                      <div className="set-control">
                        <select
                          className="set-select"
                          id="settingDictation"
                          aria-label="Лимит диктовки"
                        >
                          <option value="120">2 мин</option>
                          <option value="300">5 мин</option>
                          <option value="600">10 мин</option>
                          <option value="900">15 мин</option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Язык речи</h4>
                      </div>
                      <div className="set-control">
                        <select className="set-select" id="settingVoiceLang">
                          <option value="Русский">Русский</option>
                          <option value="English">English</option>
                        </select>
                      </div>
                    </div>
                  </div>
                  <p className="set-note" id="voiceReadyText"></p>
                </section>
                <section className="set-section">
                  <h2>Озвучивание ответов</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Голос</h4>
                        <p>Piper читает ответы вслух локальным голосом.</p>
                      </div>
                      <div className="set-control">
                        <select
                          className="set-select"
                          id="settingTtsVoice"
                        ></select>
                        <Button className="set-button" id="testVoice">
                          Прослушать
                        </Button>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>
                          <label htmlFor="settingTtsVolume">
                            Громкость озвучивания
                          </label>
                        </h4>
                      </div>
                      <div className="set-control tts-volume">
                        <input
                          type="range"
                          id="settingTtsVolume"
                          min="0"
                          max="100"
                          defaultValue="100"
                        />
                        <output id="ttsVolumeValue" htmlFor="settingTtsVolume">
                          100%
                        </output>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <div className="settings-panel" id="settings-about">
                <section className="set-section">
                  <h2>Обновления</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>
                          Версия <span id="appVersion">—</span>
                        </h4>
                        <p>Проверьте, есть ли новая версия Kernel AI.</p>
                      </div>
                      <div className="set-control">
                        <Button className="set-button" id="checkUpdates">
                          Проверить
                        </Button>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Проверять при запуске</h4>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="settingAutoUpdates"
                            aria-label="Проверять обновления при запуске"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                  </div>
                  <p className="set-note" id="updateStatus"></p>
                </section>
                <section className="set-section">
                  <h2>Журнал ошибок</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Технический журнал</h4>
                        <p>
                          Только техническая информация, без текста ваших
                          переписок.
                        </p>
                      </div>
                      <div className="set-control">
                        <Button className="set-button" id="copyLog">
                          Скопировать
                        </Button>
                        <Button className="set-button" id="openLog">
                          Открыть папку
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <div className="settings-panel" id="settings-developer">
                <section className="set-section">
                  <h2>Режим разработчика</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Активировать инструменты разработчика</h4>
                        <p>
                          Открывает тестовые настройки и показывает бейдж DEV
                          рядом с названием приложения.
                        </p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="devModeEnabled"
                            aria-label="Активировать инструменты разработчика"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                  </div>
                </section>
                <div id="devSettingsContent" hidden>
                <section className="set-section">
                  <h2>Тестирование чата</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Тестовый ответ без модели</h4>
                        <p>
                          Сообщения сохраняются в чатах, Ollama не вызывается.
                          Подходит для проверки интерфейса и истории.
                        </p>
                        <p>
                          Kernel Code имитирует ответ без правок. Ручной
                          терминал выполняет реальные команды после
                          подтверждения.
                        </p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="devMockMode"
                            aria-label="Тестовый режим чата"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Тестовые модели в меню чата</h4>
                        <p>
                          Показывает Qwen и Tema Q, когда нет установленных
                          моделей.
                        </p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="devMockModelPicker"
                            aria-label="Тестовые модели в меню чата"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div
                      className="dev-chat-subsettings"
                      id="devChatSubsettings"
                    >
                      <div className="set-row">
                        <div className="set-text">
                          <h4>Задержка ответа</h4>
                          <p>Пауза перед появлением всего тестового ответа.</p>
                        </div>
                        <div className="set-control dev-delay-control">
                          <select className="set-select" id="devResponseDelay">
                            <option value="0">Без задержки</option>
                            <option value="100">100 мс</option>
                            <option value="200">200 мс</option>
                            <option value="300">300 мс</option>
                            <option value="500">500 мс</option>
                            <option value="700">700 мс</option>
                            <option value="1000">1 сек</option>
                            <option value="1500">1,5 сек</option>
                            <option value="2000">2 сек</option>
                            <option value="3000">3 сек</option>
                            <option value="5000">5 сек</option>
                            <option value="10000">10 сек</option>
                            <option value="custom">Своя…</option>
                          </select>
                          <div
                            className="dev-delay-custom"
                            id="devDelayCustom"
                            hidden
                          >
                            <label htmlFor="devDelayInput">Задержка (мс)</label>
                            <input
                              id="devDelayInput"
                              type="number"
                              min="0"
                              max="60000"
                              step="50"
                              inputMode="numeric"
                            />
                            <Button type="button" id="devDelayPresets">
                              Готовые
                            </Button>
                          </div>
                        </div>
                      </div>
                      <div className="set-row">
                        <div className="set-text">
                          <h4>Шаблон тестового ответа</h4>
                          <p>
                            Оставьте пустым, чтобы получить эхо-ответ с текстом
                            сообщения.
                          </p>
                        </div>
                        <div className="set-control dev-template-control">
                          <textarea
                            id="devResponseTemplate"
                            className="dev-response-template"
                            rows={3}
                            maxLength={5000}
                            placeholder="Например: Тестовый ответ. Получено: {'{message}'}"
                          ></textarea>
                        </div>
                      </div>
                      <div className="set-row">
                        <div className="set-text">
                          <h4>Имитировать ошибку генерации</h4>
                          <p>
                            Проверяет, как чат показывает ошибку и возвращает
                            поле ввода в рабочее состояние.
                          </p>
                        </div>
                        <div className="set-control">
                          <label className="switch">
                            <input
                              type="checkbox"
                              id="devMockFailure"
                              aria-label="Имитировать ошибку генерации"
                            />
                            <span></span>
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Проверка соединения</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Имитировать отключённую Ollama</h4>
                        <p>
                          Проверяет индикатор и предложение установить Ollama.
                          Нажатие «Установить» запускает настоящую установку.
                        </p>
                        <p>Запуск команд и программ в Kernel Code отключён.</p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="devForceOffline"
                            aria-label="Имитировать отключённую Ollama"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Имитация установки</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Название задачи</h4>
                        <p>
                          Текст будет показан в существующей карточке прогресса
                          сверху. Скачивания и установщики не запускаются.
                        </p>
                      </div>
                      <div className="set-control dev-install-control">
                        <input
                          id="devInstallTitle"
                          type="text"
                          maxLength={120}
                          aria-label="Название задачи"
                        />
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Длительность</h4>
                        <p>Время до выбранного результата.</p>
                      </div>
                      <div className="set-control dev-install-control dev-install-duration">
                        <input
                          id="devInstallDuration"
                          type="number"
                          min="1"
                          max="600"
                          step="1"
                          inputMode="numeric"
                          aria-label="Длительность в секундах"
                        />
                        <span>секунд</span>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Исход</h4>
                        <p>Задаёт финальное состояние карточки.</p>
                      </div>
                      <div className="set-control dev-install-control">
                        <select id="devInstallOutcome" className="set-select">
                          <option value="success">Успех</option>
                          <option value="failure">Ошибка</option>
                        </select>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Текст при успехе</h4>
                        <p>Название карточки после завершения.</p>
                      </div>
                      <div className="set-control dev-install-control">
                        <input
                          id="devInstallSuccessTitle"
                          type="text"
                          maxLength={120}
                          aria-label="Текст при успехе"
                        />
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Текст при ошибке</h4>
                        <p>Название карточки и уведомления при сбое.</p>
                      </div>
                      <div className="set-control dev-install-control">
                        <input
                          id="devInstallFailureTitle"
                          type="text"
                          maxLength={120}
                          aria-label="Текст при ошибке"
                        />
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Неопределённый прогресс</h4>
                        <p>Показывает анимацию загрузки без процентов.</p>
                      </div>
                      <div className="set-control">
                        <label className="switch">
                          <input
                            type="checkbox"
                            id="devInstallIndeterminate"
                            aria-label="Неопределённый прогресс"
                          />
                          <span></span>
                        </label>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Управление</h4>
                        <p>
                          Имитировать завершение или остановить задачу вручную.
                        </p>
                      </div>
                      <div className="set-control">
                        <Button
                          type="button"
                          className="set-button primary"
                          id="devInstallStart"
                        >
                          Начать имитацию
                        </Button>
                        <Button
                          type="button"
                          className="set-button"
                          id="devInstallStop"
                          hidden
                        >
                          Остановить
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Проверка уведомлений</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Вызвать уведомление</h4>
                        <p>
                          Показывает стандартное всплывающее уведомление
                          приложения.
                        </p>
                      </div>
                      <div className="set-control dev-toast-control">
                        <input
                          id="devToastText"
                          type="text"
                          maxLength={500}
                          placeholder="Уведомление"
                          aria-label="Текст уведомления"
                        />
                        <Button
                          type="button"
                          className="set-button primary"
                          id="showDevToast"
                        >
                          Показать
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
                <section className="set-section">
                  <h2>Диагностика</h2>
                  <div className="set-group">
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Состояние приложения</h4>
                        <p>
                          Скопировать версию, пути, статус Ollama, число чатов и
                          сведения о каталоге моделей.
                        </p>
                      </div>
                      <div className="set-control">
                        <Button className="set-button" id="copyDevDiagnostics">
                          Скопировать диагностику
                        </Button>
                      </div>
                    </div>
                    <div className="set-row">
                      <div className="set-text">
                        <h4>Тестовые параметры</h4>
                        <p>
                          Вернуть параметры этой вкладки к исходным значениям.
                        </p>
                      </div>
                      <div className="set-control">
                        <Button className="set-button" id="resetDevSettings">
                          Сбросить
                        </Button>
                      </div>
                    </div>
                  </div>
                </section>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
      <div className="toast" id="toast"></div>
    </>
  );
}
