const EN: Record<string, string> = {
  "Сменить режим": "Switch mode",
  "Сводка": "Summary",
  "Файлы": "Files",
  "Изменения": "Changes",
  "Чат, модели, голос и настройки": "Chat, models, voice and settings",
  "Среда разработки с AI-агентом": "Development environment with an AI agent",
  "Kernel Code имитирует ответ без правок. Ручной терминал выполняет реальные команды после подтверждения.": "Kernel Code simulates a reply without edits. The manual terminal runs real commands after confirmation.",
  "Запуск команд и программ в Kernel Code отключён.": "Running commands and programs in Kernel Code is disabled.",
  "Уровень мышления": "Thinking level",
  "Низкий": "Low",
  "Средний": "Medium",
  "Высокий": "High",
  "Максимальный": "Maximum",
  "Максимум модели": "Model maximum",
  "Системная инструкция для чата": "Chat system prompt",
  "Показывать рассуждения модели": "Show model reasoning",
  "Лимит ответа в токенах": "Response token limit",
  "Ответы в чате": "Chat responses",
  "Лимит диктовки": "Dictation limit",
  "Применяется к моделям с поддержкой рассуждений.": "For models that support reasoning.",
  "Например, отвечай кратко и приводи примеры": "For example, be concise and include examples",
  "Ранние сообщения не вошли в контекст": "Earlier turns omitted from context",
  "Достигнут лимит ответа": "Response limit reached",
  "Контекст": "Context",
  "сек": "s",
  "мин": "min",
  "Код": "Code",
  "Копировать код": "Copy code",
  "Свои пожелания": "Custom instructions",
  "Другой вариант": "Another version",
  "Короче": "Shorter",
  "Проще": "Simpler",
  "Точнее, без выдумок": "More precise",
  "Подробнее": "More detail",
  "Объясни простыми словами": "Explain in simple terms",
  "Помоги с кодом": "Help me code",
  "Составь план": "Make a plan",
  "Можно прикрепить до 50 файлов.": "Attach up to 50 files.",
  "2 мин": "2 min",
  "5 мин": "5 min",
  "10 мин": "10 min",
  "15 мин": "15 min",

  "Статус Ollama": "Ollama status",
  "Индикатор и подпись о том, запущена ли Ollama.":
    "An indicator and a label telling whether Ollama is running.",
  Свернуть: "Minimize",
  Развернуть: "Maximize",
  Закрыть: "Close",
  "Свернуть панель": "Collapse sidebar",
  "Развернуть панель": "Expand sidebar",
  "Новый чат": "New chat",
  "Ваши чаты": "Your chats",
  Чаты: "Chats",
  "ВАШИ ЧАТЫ": "YOUR CHATS",
  "Здесь появятся ваши разговоры": "Your conversations will appear here",
  ЦП: "CPU",
  ГП: "GPU",
  ГПУ: "GPU",
  ОЗУ: "RAM",
  "Загрузка процессора": "CPU load",
  "Загрузка видеокарты": "GPU load",
  "Загрузка памяти": "RAM usage",
  "Подключение к Ollama…": "Connecting to Ollama…",
  Меню: "Menu",
  Чат: "Chat",
  Модели: "Models",
  История: "History",
  Настройки: "Settings",
  "Изменить ширину панели (двойной клик — сбросить)":
    "Resize sidebar (double-click to reset)",
  "Ваш локальный AI-помощник": "Your local AI assistant",
  "Выбрать модель": "Choose model",
  "Загрузка моделей…": "Loading models…",
  "О чём поговорим": "What shall we",
  "сегодня?": "talk about today?",
  "Прикрепить файлы": "Attach files",
  "Напишите сообщение…": "Type a message…",
  "Голосовой ввод": "Voice input",
  Отправить: "Send",
  Остановить: "Stop",
  "Локальная обработка": "Processed locally",
  "Установить Ollama": "Install Ollama",
  Обновить: "Refresh",
  "Обновлён список моделей": "Model list updated",
  "Установить другую модель": "Install another model",
  "Введите имя модели из библиотеки Ollama.":
    "Enter a model name from the Ollama library.",
  "например, llama3.2:3b": "e.g. llama3.2:3b",
  Установить: "Install",
  "Поиск по истории…": "Search history…",
  "Поиск по истории": "Search history",
  "Всего чатов: {n}": "Total chats: {n}",
  "Найдено: {n} из {total}": "Found: {n} of {total}",
  Выбрать: "Select",
  "Выбрать всё": "Select all",
  "Выбрано: {n}": "Selected: {n}",
  Отменить: "Cancel",
  "Удалить всё": "Delete all",
  "Удалить выбранное": "Delete selected",
  "Удалить всю историю?": "Delete all chats?",
  "Удалить выбранные чаты?": "Delete selected chats?",
  "Будет удалена вся история ({n}). Восстановить чаты будет невозможно.":
    "All chats ({n}) will be deleted. This cannot be undone.",
  "Выбрано чатов для удаления: {n}. Восстановить их будет невозможно.":
    "Chats selected for deletion: {n}. This cannot be undone.",
  "Не удалось удалить чаты": "Couldn't delete chats",
  "Не удалось сохранить историю.": "Couldn't save the chat history.",
  "Удалено чатов: {n}": "Chats deleted: {n}",
  "Изменения применяются сразу.": "Changes are applied instantly.",
  "Разделы настроек": "Settings sections",
  Основные: "General",
  Модель: "Model",
  Голос: "Voice",
  "О приложении": "About",
  "Внешний вид": "Appearance",
  Тема: "Theme",
  "Тёмная или светлая тема приложения.": "Dark or light app theme.",
  Тёмная: "Dark",
  Светлая: "Light",
  "Язык приложения": "App language",
  "Язык интерфейса. Язык голосового ввода переключится вместе с ним.":
    "Interface language. The voice input language switches with it.",
  "Боковая панель": "Sidebar",
  "Мониторинг системы": "System monitoring",
  "Показывает нагрузку на компьютер в боковой панели. По умолчанию выключен.":
    "Shows computer load in the sidebar. Off by default.",
  Процессор: "Processor",
  Видеокарта: "Graphics card",
  "Оперативная память": "Memory (RAM)",
  "Где работает модель": "Where the model runs",
  Ответы: "Replies",
  "Стиль ответов": "Reply style",
  "Баланс точности и креативности.": "Balance between accuracy and creativity.",
  Точнее: "Precise",
  Баланс: "Balanced",
  Креативнее: "Creative",
  Сбалансированно: "Balanced",
  "Длина контекста": "Context length",
  "Сколько текста модель удерживает в разговоре.":
    "How much text the model keeps in a conversation.",
  "Авто (по умолчанию)": "Auto (default)",
  "Держать модель в памяти": "Keep model in memory",
  "Как долго модель остаётся загруженной после ответа.":
    "How long the model stays loaded after a reply.",
  "5 минут": "5 minutes",
  "5 минут (по умолчанию)": "5 minutes (default)",
  "15 минут": "15 minutes",
  "15 минут (по умолчанию)": "15 minutes (default)",
  "1 час": "1 hour",
  "Пока открыта программа": "While the app is open",
  "Выгружать сразу после ответа": "Unload right after the reply",
  "Освободить память": "Free up memory",
  "Выгрузить все загруженные модели прямо сейчас.":
    "Unload all loaded models right now.",
  Освободить: "Free up",
  "Оперативная память ": "Memory ",
  "Качество распознавания": "Recognition quality",
  "Whisper распознаёт речь локально на вашем компьютере.":
    "Whisper recognizes speech locally on your computer.",
  "Точнее (small, около 470 МБ)": "More accurate (small, ~470 MB)",
  "Быстрее (base, около 140 МБ)": "Faster (base, ~140 MB)",
  "Точнее (~470 МБ)": "More accurate (~470 MB)",
  "Быстрее (~140 МБ)": "Faster (~140 MB)",
  "Режим разработчика": "Developer mode",
  "Активировать инструменты разработчика": "Enable developer tools",
  "Открывает тестовые настройки и показывает бейдж DEV рядом с названием приложения.":
    "Reveals testing controls and shows the DEV badge next to the app name.",
  "Автоматически увеличивается по мере заполнения чата и при загрузке больших файлов.":
    "Automatically expands as the conversation grows or large files are attached.",
  "Максимальная длина ответа. Модель учитывает этот лимит при генерации.":
    "Maximum reply length. The model follows this limit when generating.",
  "Язык речи": "Speech language",
  Русский: "Russian",
  Авто: "Auto",
  "Озвучивание ответов": "Reading replies aloud",
  "Piper читает ответы вслух локальным голосом.":
    "Piper reads replies aloud with a local voice.",
  Прослушать: "Preview",
  Обновления: "Updates",
  Версия: "Version",
  "Проверьте, есть ли новая версия Kernel AI.":
    "Check whether a new version of Kernel AI is available.",
  Проверить: "Check",
  "Проверять при запуске": "Check on startup",
  "Проверять обновления при запуске": "Check for updates on startup",
  "Журнал ошибок": "Error log",
  "Технический журнал": "Technical log",
  "Только техническая информация, без текста ваших переписок.":
    "Technical information only, without the text of your conversations.",
  Скопировать: "Copy",
  "Открыть папку": "Open folder",
  Ок: "OK",
  Отмена: "Cancel",
  "Не сейчас": "Not now",
  Понятно: "Got it",
  Разрешить: "Allow",
  "Не разрешать": "Don't allow",
  "Переименовать чат": "Rename chat",
  "Название чата": "Chat name",
  Сохранить: "Save",
  "Название изменено": "Name changed",
  "Не удалось переименовать чат": "Couldn't rename the chat",
  "Удалить чат?": "Delete chat?",
  "«{title}» будет удалён без возможности восстановления.":
    '"{title}" will be deleted permanently.',
  Удалить: "Delete",
  "Чат удалён": "Chat deleted",
  Переименовать: "Rename",
  Я: "Me",
  Копировать: "Copy",
  Вырезать: "Cut",
  Вставить: "Paste",
  "Выделить всё": "Select all",
  "Не удалось получить доступ к буферу обмена.": "Couldn't access the clipboard.",
  "Не удалось вставить текст. Используйте Ctrl+V.": "Couldn't paste text. Use Ctrl+V.",
  Скопировано: "Copied",
  Озвучить: "Read aloud",
  Повторить: "Retry",
  Изменить: "Edit",
  "Нет моделей — откройте «Модели»": 'No models — open "Models"',
  "Модели не найдены.": "No models found.",
  "Проверьте наличие models.json рядом с main.py.":
    "Make sure models.json is next to main.py.",
  "Путь каталога: {path}": "Catalogue path: {path}",
  "не определён": "not defined",
  "Локальная языковая модель.": "Local language model.",
  Установлена: "Installed",
  "Удалить модель?": "Delete model?",
  "{name} будет удалена с компьютера.":
    "{name} will be removed from your computer.",
  "Модель удалена": "Model deleted",
  "Загрузка модели началась": "Model download started",
  Действия: "Actions",
  "Действия с чатом «{title}»": 'Actions for chat "{title}"',
  "История пуста или ничего не найдено.":
    "History is empty or nothing was found.",
  "{n} сообщений": "{n} messages",
  Открыть: "Open",
  Имя: "Rename",
  Экспорт: "Export",
  "Убрать {name}": "Remove {name}",
  "Сначала установите или выберите модель.": "Install or select a model first.",
  "Думаю…": "Thinking…",
  "{n} ток/с": "{n} tok/s",
  " · контекст ~{n} токенов": " · context ~{n} tokens",
  "Ошибка: {e}": "Error: {e}",
  "Whisper готов к работе.": "Whisper is ready.",
  "При первом использовании компоненты будут скачаны.":
    "Components can be downloaded on first use.",
  "Не удалось воспроизвести звук.": "Could not play the audio.",
  "Идёт запись… нажмите микрофон, чтобы закончить.":
    "Recording… press the microphone to finish.",
  "Не удалось включить микрофон: {e}": "Could not turn on the microphone: {e}",
  "Распознаю речь локально…": "Recognizing speech locally…",
  "Не найден Python bridge. Запускайте приложение через main.py.":
    "Python bridge not found. Launch the app via main.py.",
  "Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок.":
    "Couldn't load the model catalogue. Check models.json and the error log.",
  "Ollama подключена": "Ollama connected",
  "Ollama не запущена": "Ollama is not running",
  "Ollama не установлена. Её можно установить со страницы моделей.":
    "Ollama is not installed. You can install it from the Models page.",
  "Ошибка модели": "Model error",
  "Можно прикрепить не более четырёх файлов.":
    "You can attach up to four files.",
  "{name}: файл больше 25 МБ.": "{name}: file is larger than 25 MB.",
  "Введите имя модели.": "Enter a model name.",
  "Выгружено моделей: {n}": "Models unloaded: {n}",
  "Доступна версия {v}. Установка обновления пока требует отдельной проверки.":
    "Version {v} is available. Installing updates still needs a separate check.",
  "У вас актуальная версия.": "You are up to date.",
  "Журнал скопирован": "Log copied",
  "Привет! Это проверка озвучивания Kernel AI.":
    "Hello! This is a Kernel AI speech test.",
  "Загружаю модель в память": "Loading the model into memory",
  "Анализирую запрос": "Analyzing the request",
  Думаю: "Thinking",
  "Скачиваю Ollama…": "Downloading Ollama…",
  "Устанавливаю Ollama…": "Installing Ollama…",
  "Скачиваю Visual C++": "Downloading Visual C++",
  "Скачиваю движок Whisper": "Downloading the Whisper engine",
  "Скачиваю движок Whisper…": "Downloading the Whisper engine…",
  "Скачиваю модель Whisper": "Downloading the Whisper model",
  "Скачиваю модель распознавания речи…": "Downloading the speech model…",
  "Установить Ollama?": "Install Ollama?",
  "Ollama — это программа, которая запускает нейросети на вашем компьютере; без неё чат не работает. Установщик будет скачан с официального сайта ollama.com и установлен автоматически. Это может занять несколько минут.":
    "Ollama is the program that runs neural networks on your computer; the chat does not work without it. The installer will be downloaded from the official ollama.com site and installed automatically. This may take a few minutes.",
  "Сначала нужна Ollama": "Ollama is needed first",
  "Чтобы скачивать модели, нужна Ollama, но она ещё не установлена. Установить Ollama сейчас?":
    "Downloading models requires Ollama, which is not installed yet. Install Ollama now?",
  "Установить модель?": "Install the model?",
  "Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?":
    "The model {name}{size} will be downloaded. This may take a while and use disk space. Install it?",
  "Установить распознавание речи?": "Install speech recognition?",
  "Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?":
    "Voice input needs Whisper. It runs on your computer and never sends your speech to the internet. About {size} will be downloaded; if Visual C++ components are missing, they will be installed too. Install now?",
  "Установить голос для озвучивания?": "Install a voice for reading aloud?",
  "Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?":
    'Reading aloud needs the Piper voice "{voice}". It runs on your computer. Download and install it now?',
  "Разрешить доступ к микрофону?": "Allow microphone access?",
  "Kernel AI использует микрофон только пока вы записываете голос. Запись обрабатывается на вашем компьютере и никуда не отправляется.":
    "Kernel AI uses the microphone only while you are recording. The recording is processed on your computer and is not sent anywhere.",
  "Нет доступа к микрофону": "No microphone access",
  "Система запретила доступ к микрофону. Откройте Параметры Windows → Конфиденциальность → Микрофон, разрешите доступ приложениям и попробуйте снова.":
    "The system blocked microphone access. Open Windows Settings → Privacy → Microphone, allow access for apps, and try again.",
  "Не удалось запустить установку.": "Couldn't start the installation.",
  Готово: "Done",
  "Не удалось установить": "Installation failed",
  "Ollama установлена": "Ollama installed",
  "Whisper установлен": "Whisper installed",
  "Голос установлен": "Voice installed",
  "Модель {name} установлена": "Model {name} installed",
  "Загрузка модели {name}": "Downloading model {name}",
  "Установка Whisper…": "Installing Whisper…",
  "Устанавливаю голос…": "Installing the voice…",
  "Подготавливаю распознавание речи…": "Preparing speech recognition…",
  "Whisper установлен. Нажмите микрофон ещё раз.":
    "Whisper is installed. Press the microphone again.",
  "Не удалось установить Whisper: {e}": "Could not install Whisper: {e}",
  "Не удалось установить голос: {e}": "Could not install the voice: {e}",
  "Ошибка установки: {e}": "Installation error: {e}",
  "Готовлю озвучивание…": "Preparing speech…",
};
Object.assign(EN, {
  "Удалить сообщение?": "Delete message?",
  "Сообщение и ответ модели на него будут удалены.":
    "The message and the model's reply to it will be deleted.",
  "Сообщение будет удалено.": "The message will be deleted.",
  "Это последнее сообщение, поэтому чат тоже будет удалён.":
    "This is the last message, so the chat will be deleted too.",
  "Сообщение удалено": "Message deleted",
  "Не удалось удалить сообщение": "Couldn't delete the message",
  "Изменить сообщение?": "Edit message?",
  "Сообщения после него будут удалены, когда вы отправите изменённый текст.":
    "The messages after it will be removed once you send the edited text.",
  Изображение: "Image",
  "Открыть изображение": "Open image",
});
Object.assign(EN, {
  "Версия для разработчиков": "Developer version",
  "Для разработчиков": "Developer tools",
  "Тестирование чата": "Chat testing",
  "Тестовый ответ без модели": "Mock replies without a model",
  "Сообщения сохраняются в чатах, Ollama не вызывается. Подходит для проверки интерфейса и истории.":
    "Messages are saved in chats without calling Ollama. Useful for testing the interface and history.",
  "Задержка ответа": "Reply delay",
  "Проверка отображения постепенной генерации.":
    "Test the streaming reply display.",
  "Без задержки": "No delay",
  "Шаблон тестового ответа": "Mock reply template",
  "Оставьте пустым, чтобы получить эхо-ответ с текстом сообщения.":
    "Leave empty to echo the message text.",
  "Имитировать ошибку генерации": "Simulate a generation error",
  "Проверяет, как чат показывает ошибку и возвращает поле ввода в рабочее состояние.":
    "Check how the chat displays an error and recovers the input.",
  "Имитировать отключённую Ollama": "Simulate Ollama offline",
  "Проверяет индикатор и предложение установить Ollama. Нажатие «Установить» запускает настоящую установку. Тестовый чат продолжит работать.":
    "Tests the connection indicator and install prompt. Clicking Install starts the real installer. Mock chat keeps working.",
  Диагностика: "Diagnostics",
  "Состояние приложения": "App status",
  "Скопировать версию, пути, статус Ollama, число чатов и сведения о каталоге моделей.":
    "Copy version, paths, Ollama status, chat count, and model catalogue details.",
  "Скопировать диагностику": "Copy diagnostics",
  "Тестовые параметры": "Mock settings",
  "Вернуть параметры этой вкладки к исходным значениям.":
    "Restore this tab's default settings.",
  Сбросить: "Reset",
  "Без Ollama": "Without Ollama",
  "Тестовый ответ без Ollama.": "Mock reply without Ollama.",
  "Тестовая ошибка генерации (режим разработчика).":
    "Simulated generation error (developer mode).",
  "Режим разработчика: тестовый ответ": "Developer mode: mock reply",
  "Не удалось сохранить тестовый параметр: {e}":
    "Couldn't save mock setting: {e}",
  "Не удалось обновить список моделей: {e}":
    "Couldn't refresh the model list: {e}",
  "Диагностика скопирована": "Diagnostics copied",
  "Не удалось скопировать диагностику: {e}": "Couldn't copy diagnostics: {e}",
  "Тестовые параметры сброшены": "Mock settings reset",
  "Не удалось сбросить тестовые параметры: {e}":
    "Couldn't reset mock settings: {e}",
});
Object.assign(EN, {
  "Своя…": "Custom…",
  "Задержка (мс)": "Delay (ms)",
  Готовые: "Presets",
  "Проверка отображения постепенной генерации.":
    "Check how the reply appears after a delay.",
  "Проверка уведомлений": "Notification testing",
  "Вызвать уведомление": "Show a notification",
  "Показывает стандартное всплывающее уведомление приложения.":
    "Shows the app's standard toast notification.",
  Показать: "Show",
  Уведомление: "Notification",
  "Редактирование сообщения": "Editing message",
  "Отменить изменение": "Cancel edit",
  "Не удалось применить изменение. Исходный чат восстановлен.":
    "Couldn't apply the edit. The original chat was restored.",
});
Object.assign(EN, {
  "Пауза перед появлением всего тестового ответа.":
    "Pause before the full mock reply appears.",
  "100 мс": "100 ms",
  "200 мс": "200 ms",
  "300 мс": "300 ms",
  "500 мс": "500 ms",
  "700 мс": "700 ms",
  "1 сек": "1 sec",
  "1,5 сек": "1.5 sec",
  "2 сек": "2 sec",
  "3 сек": "3 sec",
  "5 сек": "5 sec",
  "10 сек": "10 sec",
  "Текст уведомления": "Notification text",
});
Object.assign(EN, {
  Кастомизация: "Customization",
  "Файл «{name}» превышает безопасный предел {size}.":
    "File “{name}” exceeds the safe limit of {size}.",
  "Общий размер вложений превышает безопасный предел {size}.":
    "Total attachment size exceeds the safe limit of {size}.",
});
Object.assign(EN, {
  "Имитация установки": "Installation simulation",
  "Название задачи": "Task title",
  "Текст будет показан в существующей карточке прогресса сверху. Скачивания и установщики не запускаются.":
    "Text appears in the existing progress card at the top. No download or installer runs.",
  Длительность: "Duration",
  "Время до выбранного результата.": "Time until the selected result.",
  секунд: "seconds",
  Исход: "Outcome",
  "Задаёт финальное состояние карточки.":
    "Sets the final state of the progress card.",
  Успех: "Success",
  Ошибка: "Failure",
  "Текст при успехе": "Success text",
  "Название карточки после завершения.": "Card title after completion.",
  "Текст при ошибке": "Failure text",
  "Название карточки и уведомления при сбое.":
    "Card and notification text on failure.",
  "Неопределённый прогресс": "Indeterminate progress",
  "Показывает анимацию загрузки без процентов.":
    "Shows a loading animation without a percentage.",
  Управление: "Controls",
  "Имитировать завершение или остановить задачу вручную.":
    "Simulate completion or stop the task manually.",
  "Начать имитацию": "Start simulation",
  "Загрузка тестового компонента": "Loading test component",
  "Тестовая установка завершена": "Test installation completed",
  "Ошибка тестовой установки": "Test installation failed",
  "Сначала дождитесь завершения другой задачи.":
    "Wait for the other task to finish first.",
  "Имитация установки остановлена": "Installation simulation stopped",
});
export let lang = "ru";
export function tr(ru: string, vars?: Record<string, unknown>) {
  let s = lang === "en" && EN[ru] !== undefined ? EN[ru] : ru;
  if (vars)
    s = s.replace(/\{(\w+)\}/g, (m, k) =>
      vars[k] !== undefined ? String(vars[k]) : m,
    );
  return s;
}
Object.assign(EN, {
  "Закрыть приложение?": "Close the app?",
  "Текст черновика сохранён. Прикреплённые файлы и текущая генерация не сохраняются. Закрыть?":
    "Your draft text is saved. Attached files and the current response will not be saved. Close?",
  "Продолжить работу": "Keep working",
  "Показать ещё": "Show more",
  "Открыть всю историю": "Open full history",
  Восстановить: "Restore",
  "Дождитесь обработки вложений.":
    "Wait for the attachments to finish processing.",
  "Удаление модели": "model deletion",
  "перемещение окна": "window movement",
  "Не удалось выполнить действие: {e}": "Couldn't complete the action: {e}",
  "Не удалось сохранить настройку: {e}": "Couldn't save the setting: {e}",
  "{done} из {total}": "{done} of {total}",
});
/* texts that come from the Python side */
Object.assign(EN, {
  "Тестовые модели в меню чата": "Test models in the chat menu",
  "Показывает Qwen и Tema Q, когда нет установленных моделей.":
    "Shows Qwen and Tema Q when no models are installed.",
});
Object.assign(EN, {
  "Проверка соединения": "Connection testing",
  "Нет моделей — откройте «": "No models — open “",
});
Object.assign(EN, {
  "＋ Добавить модель": "＋ Add model",
  "Настройки текущего чата": "Current chat settings",
  "Громкость озвучивания": "Speech volume",
  "Показать подробности": "Show details",
  "Скрыть подробности": "Hide details",
});
Object.assign(EN, {
  "Прикрепить файл": "Attach a file",
  "Выберите тип файла": "Choose a file type",
  Изображения: "Images",
  "Фотографии и другие картинки": "Photos and other images",
  "PDF-документ": "PDF document",
  "Документы PDF": "PDF documents",
  "Документ Word": "Word document",
  "Файлы DOCX": "DOCX files",
  "Текст и код": "Text and code",
  "TXT, CSV, JSON и исходный код": "TXT, CSV, JSON, and source code",
  "Все файлы": "All files",
  "Любой формат файла": "Any file format",
  "{name}: файл больше 10 МБ.": "{name}: file is larger than 10 MB.",
  "Суммарный размер вложений не должен превышать 20 МБ.":
    "Attachments must not exceed 20 MB in total.",
});
export function trb(s?: string | null) {
  if (!s) return "";
  if (lang !== "en" || !s) return s;
  if (EN[s] !== undefined) return EN[s];
  return s
    .replace(/ из /g, " of ")
    .replace(/ГБ/g, "GB")
    .replace(/МБ/g, "MB")
    .replace(/Мбит\/с/g, "Mbit/s")
    .replace(/осталось/g, "left");
}
const CYR = /[А-Яа-яЁё]/;
const I18N_ATTRS = ["placeholder", "title", "aria-label", "data-tip"];
Object.assign(EN, {
  "Подпись статуса": "Status caption",
  "Текст «Ollama подключена» рядом с индикатором.":
    "The “Ollama connected” text next to the indicator.",
  "Положение индикатора": "Indicator position",
  "В свёрнутой панели индикатор всегда по центру.":
    "In the collapsed panel the indicator is always centred.",
  Слева: "Left",
  "По центру": "Centre",
  Справа: "Right",
});
const originalAttributes = new WeakMap<Element, Record<string, string>>();
const originals = new WeakMap<Node, string>();
export function translateDom(root: HTMLElement = document.body) {
  root = root || document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || p.closest("script,style,[data-no-i18n]"))
        return NodeFilter.FILTER_REJECT;
      return originals.has(n) || (n.nodeValue?.trim() && CYR.test(n.nodeValue))
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach((n) => {
    const original = originals.get(n) ?? n.nodeValue ?? "";
    originals.set(n, original);
    const key = original.trim();
    const out =
      lang === "en" && EN[key] !== undefined
        ? original.replace(key, () => EN[key])
        : original;
    if (n.nodeValue !== out) n.nodeValue = out;
  });
  root
    .querySelectorAll("[placeholder],[title],[aria-label],[data-tip]")
    .forEach((el) => {
      if (el.closest("[data-no-i18n]")) return;
      I18N_ATTRS.forEach((a) => {
        if (!el.hasAttribute(a)) return;
        const store = originalAttributes.get(el) ?? {};
        originalAttributes.set(el, store);
        if (store[a] === undefined) {
          const v = el.getAttribute(a);
          if (!v || !CYR.test(v)) return;
          store[a] = v;
        }
        const key = store[a].trim();
        el.setAttribute(
          a,
          lang === "en" && EN[key] !== undefined ? EN[key] : store[a],
        );
      });
    });
}

export function useLanguage(next?: string) {
  lang = next === "en" ? "en" : "ru";
}
Object.assign(EN, {
  "Загрузка отменена": "Download cancelled",
  "Имитация установки остановлена": "Installation simulation stopped",
});
