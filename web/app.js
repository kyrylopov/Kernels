async function copyViaApi(text){
  try{
    if(api()&&api().copy_text){const r=await api().copy_text(String(text||""));if(r&&r.ok)return true}
  }catch(e){}
  try{await navigator.clipboard.writeText(String(text||""));return true}catch(e){return false}
}
const $ = (id) => document.getElementById(id);
const state = {
  settings: {}, chats: [], models: [], history: [], chatId: null, editingMessage: null,
  attachments: [], attachmentDrafts: new Map(), taskId: null, generating: false, currentView: "chat",
  voiceStream: null, audioContext: null, processor: null, voiceChunks: [], fileReadPending: 0,
  lastAnswer: "", lastUserText: "",
  sendPending: false, pendingAttachments: [], earlyEvents: [], genChatId: null, liveRaw: "", liveBody: null, liveWrap: null,
  voiceSource: null, voiceRate: 16000, voiceSamples: 0, voiceLimitHit: false,
  micStarting: false, micStopping: false, transcribing: false, modelPullId: null,
  modelPullSource: null, modelProgressText: {}
};
const api = () => window.pywebview && window.pywebview.api;
const MAX_ATTACHMENT_BYTES=512*2**20;
const MAX_TOTAL_ATTACHMENT_BYTES=512*2**20;
const DEFAULT_MODEL_NAME="Tema Q R7.0";
let toastTimer;
const DRAFT_PREFIX="kernelai.draft.";
const HISTORY_PAGE_SIZE=100;
const SIDEBAR_CHAT_LIMIT=100;
let historyVisible=HISTORY_PAGE_SIZE,historySearchTimer=0;
function draftKey(chatId=state.chatId){return DRAFT_PREFIX+(chatId||"new")}
function stashAttachments(){const key=state.chatId||"new";if(state.attachments.length)state.attachmentDrafts.set(key,state.attachments);else state.attachmentDrafts.delete(key)}
function discardChatDraft(chatId){
  try{localStorage.removeItem(draftKey(chatId))}catch(e){}
  const files=state.attachmentDrafts.get(chatId)||[];
  files.forEach(a=>{if(a.preview&&a.preview.startsWith("blob:"))URL.revokeObjectURL(a.preview)});
  state.attachmentDrafts.delete(chatId);
}
function saveDraft(chatId=state.chatId){
  flushComposerSwap();
  const input=$("promptInput");if(!input)return;
  try{const value=state.editingMessage?.previousText??input.value;if(value.trim())localStorage.setItem(draftKey(chatId),value);else localStorage.removeItem(draftKey(chatId))}catch(e){/* Drafts are best-effort when local storage is unavailable. */}
}
function restoreDraft(chatId=state.chatId){
  const input=$("promptInput");if(!input)return;
  try{input.value=localStorage.getItem(draftKey(chatId))||""}catch(e){input.value=""}
  autoGrow();
}
async function confirmWindowClose(){
  saveDraft();
  const hasWork=!!($("promptInput").value.trim()||state.attachments.length||state.attachmentDrafts.size||state.pendingAttachments.length||state.fileReadPending||state.sendPending||state.generating);
  if(!hasWork)return true;
  return !!(await uiConfirm({title:tr("Закрыть приложение?"),message:tr("Текст черновика сохранён. Прикреплённые файлы и текущая генерация не сохраняются. Закрыть?"),confirmText:tr("Закрыть"),cancelText:tr("Продолжить работу")}));
}
window.confirmWindowClose=confirmWindowClose;
window.saveDraft=saveDraft;
window.addEventListener("beforeunload",()=>saveDraft());

/* ---------- language (Russian / English) ---------- */
const EN={"Статус Ollama": "Ollama status", "Индикатор и подпись о том, запущена ли Ollama.": "An indicator and a label telling whether Ollama is running.", "Свернуть": "Minimize", "Развернуть": "Maximize", "Закрыть": "Close", "Свернуть панель": "Collapse sidebar", "Развернуть панель": "Expand sidebar", "Новый чат": "New chat", "Ваши чаты": "Your chats", "Чаты": "Chats", "ВАШИ ЧАТЫ": "YOUR CHATS", "Здесь появятся ваши разговоры": "Your conversations will appear here", "ЦП": "CPU", "ГП": "GPU", "ГПУ": "GPU", "ОЗУ": "RAM", "Загрузка процессора": "CPU load", "Загрузка видеокарты": "GPU load", "Загрузка памяти": "RAM usage", "Подключение к Ollama…": "Connecting to Ollama…", "Локальный помощник": "Local assistant", "Меню": "Menu", "Открыть меню разделов": "Open sections menu", "Чат": "Chat", "Модели": "Models", "История": "History", "Настройки": "Settings", "Изменить ширину панели (двойной клик — сбросить)": "Resize sidebar (double-click to reset)", "Ваш локальный AI-помощник": "Your local AI assistant", "Выбрать модель": "Choose model", "Загрузка моделей…": "Loading models…", "О чём поговорим": "What shall we", "сегодня?": "talk about today?", "Прикрепить файлы": "Attach files", "Напишите сообщение…": "Type a message…", "Голосовой ввод": "Voice input", "Отправить": "Send", "Остановить": "Stop",  "Локальная обработка": "Processed locally", "Управляйте моделями, установленными на вашем компьютере.": "Manage the models installed on your computer.", "Установить Ollama": "Install Ollama", "Обновить": "Refresh", "Обновлён список моделей": "Model list updated", "Установить другую модель": "Install another model", "Введите имя модели из библиотеки Ollama.": "Enter a model name from the Ollama library.", "например, llama3.2:3b": "e.g. llama3.2:3b", "Установить": "Install", "Все ваши разговоры хранятся локально.": "All your conversations are stored locally.", "⌕  Поиск по истории…": "⌕  Search history…", "Изменения применяются сразу.": "Changes are applied instantly.", "Разделы настроек": "Settings sections", "Основные": "General", "Модель": "Model", "Голос": "Voice", "О приложении": "About", "Внешний вид": "Appearance", "Тема": "Theme", "Тёмная или светлая тема приложения.": "Dark or light app theme.", "Тёмная": "Dark", "Светлая": "Light", "Язык приложения": "App language", "Язык интерфейса. Язык голосового ввода переключится вместе с ним.": "Interface language. The voice input language switches with it.", "Боковая панель": "Sidebar", "Мониторинг системы": "System monitoring", "Показывает нагрузку на компьютер в боковой панели. По умолчанию выключен.": "Shows computer load in the sidebar. Off by default.", "Процессор": "Processor", "Видеокарта": "Graphics card", "Оперативная память": "Memory (RAM)", "Где работает модель": "Where the model runs", "Ответы": "Replies", "Стиль ответов": "Reply style", "Баланс точности и креативности.": "Balance between accuracy and creativity.", "Точнее": "Precise", "Баланс": "Balanced", "Креативнее": "Creative", "Сбалансированно": "Balanced", "Длина контекста": "Context length", "Сколько текста модель удерживает в разговоре.": "How much text the model keeps in a conversation.", "Авто (по умолчанию)": "Auto (default)", "Держать модель в памяти": "Keep model in memory", "Как долго модель остаётся загруженной после ответа.": "How long the model stays loaded after a reply.", "5 минут (по умолчанию)": "5 minutes (default)", "15 минут": "15 minutes", "1 час": "1 hour", "Пока открыта программа": "While the app is open", "Выгружать сразу после ответа": "Unload right after the reply", "Освободить память": "Free up memory", "Выгрузить все загруженные модели прямо сейчас.": "Unload all loaded models right now.", "Освободить": "Free up", "Оперативная память ": "Memory ", "Качество распознавания": "Recognition quality", "Whisper распознаёт речь локально на вашем компьютере.": "Whisper recognizes speech locally on your computer.", "Точнее (small, около 470 МБ)": "More accurate (small, ~470 MB)", "Быстрее (base, около 140 МБ)": "Faster (base, ~140 MB)", "Язык речи": "Speech language", "Русский": "Russian", "Авто": "Auto", "Озвучивание ответов": "Reading replies aloud", "Piper читает ответы вслух локальным голосом.": "Piper reads replies aloud with a local voice.", "Прослушать": "Preview", "Обновления": "Updates", "Версия": "Version", "Проверьте, есть ли новая версия Kernel AI.": "Check whether a new version of Kernel AI is available.", "Проверить": "Check", "Проверять при запуске": "Check on startup", "Проверять обновления при запуске": "Check for updates on startup", "Журнал ошибок": "Error log", "Технический журнал": "Technical log", "Только техническая информация, без текста ваших переписок.": "Technical information only, without the text of your conversations.", "Скопировать": "Copy", "Открыть папку": "Open folder", "Ок": "OK", "Отмена": "Cancel", "Не сейчас": "Not now", "Понятно": "Got it", "Разрешить": "Allow", "Не разрешать": "Don't allow", "Переименовать чат": "Rename chat", "Название чата": "Chat name", "Сохранить": "Save", "Название изменено": "Name changed", "Не удалось переименовать чат": "Couldn't rename the chat", "Удалить чат?": "Delete chat?", "«{title}» будет удалён без возможности восстановления.": "\"{title}\" will be deleted permanently.", "Удалить": "Delete", "Чат удалён": "Chat deleted", "Переименовать": "Rename", "Я": "Me", "Копировать": "Copy", "Скопировано": "Copied", "Озвучить": "Read aloud", "Повторить": "Retry", "Изменить": "Edit", "Нет моделей — откройте «Модели»": "No models — open \"Models\"", "Модели не найдены.": "No models found.", "Проверьте наличие models.json рядом с main.py.": "Make sure models.json is next to main.py.", "Путь каталога: {path}": "Catalogue path: {path}", "не определён": "not defined", "Локальная языковая модель.": "Local language model.", "Установлена": "Installed", "Удалить модель?": "Delete model?", "{name} будет удалена с компьютера.": "{name} will be removed from your computer.", "Модель удалена": "Model deleted", "Загрузка модели началась": "Model download started", "Действия": "Actions", "Действия с чатом «{title}»": "Actions for chat \"{title}\"", "История пуста или ничего не найдено.": "History is empty or nothing was found.", "{n} сообщений": "{n} messages", "Открыть": "Open", "Имя": "Rename", "Экспорт": "Export", "Убрать {name}": "Remove {name}", "Сначала установите или выберите модель.": "Install or select a model first.", "Думаю…": "Thinking…", "{n} ток/с": "{n} tok/s", " · контекст ~{n} токенов": " · context ~{n} tokens", "Ошибка: {e}": "Error: {e}", "Whisper готов к работе.": "Whisper is ready.", "При первом использовании компоненты будут скачаны.": "Components can be downloaded on first use.", "Не удалось воспроизвести звук.": "Could not play the audio.", "Идёт запись… нажмите микрофон, чтобы закончить.": "Recording… press the microphone to finish.", "Не удалось включить микрофон: {e}": "Could not turn on the microphone: {e}", "Распознаю речь локально…": "Recognizing speech locally…", "Не найден Python bridge. Запускайте приложение через main.py.": "Python bridge not found. Launch the app via main.py.", "Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок.": "Couldn't load the model catalogue. Check models.json and the error log.", "Ollama подключена": "Ollama connected", "Ollama не запущена": "Ollama is not running", "Ollama не установлена. Её можно установить со страницы моделей.": "Ollama is not installed. You can install it from the Models page.", "Ошибка модели": "Model error", "Можно прикрепить не более четырёх файлов.": "You can attach up to four files.", "{name}: файл больше 25 МБ.": "{name}: file is larger than 25 MB.", "Введите имя модели.": "Enter a model name.", "Выгружено моделей: {n}": "Models unloaded: {n}", "Доступна версия {v}. Установка обновления пока требует отдельной проверки.": "Version {v} is available. Installing updates still needs a separate check.", "У вас актуальная версия.": "You are up to date.", "Журнал скопирован": "Log copied", "Привет! Это проверка озвучивания Kernel AI.": "Hello! This is a Kernel AI speech test.", "Загружаю модель в память": "Loading the model into memory", "Анализирую запрос": "Analyzing the request", "Думаю": "Thinking", "Скачиваю Ollama…": "Downloading Ollama…", "Устанавливаю Ollama…": "Installing Ollama…", "Скачиваю Visual C++": "Downloading Visual C++", "Скачиваю движок Whisper": "Downloading the Whisper engine", "Скачиваю движок Whisper…": "Downloading the Whisper engine…", "Скачиваю модель Whisper": "Downloading the Whisper model", "Скачиваю модель распознавания речи…": "Downloading the speech model…", "Установить Ollama?": "Install Ollama?", "Ollama — это программа, которая запускает нейросети на вашем компьютере; без неё чат не работает. Установщик будет скачан с официального сайта ollama.com и установлен автоматически. Это может занять несколько минут.": "Ollama is the program that runs neural networks on your computer; the chat does not work without it. The installer will be downloaded from the official ollama.com site and installed automatically. This may take a few minutes.", "Сначала нужна Ollama": "Ollama is needed first", "Чтобы скачивать модели, нужна Ollama, но она ещё не установлена. Установить Ollama сейчас?": "Downloading models requires Ollama, which is not installed yet. Install Ollama now?", "Установить модель?": "Install the model?", "Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?": "The model {name}{size} will be downloaded. This may take a while and use disk space. Install it?", "Установить распознавание речи?": "Install speech recognition?", "Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?": "Voice input needs Whisper. It runs on your computer and never sends your speech to the internet. About {size} will be downloaded; if Visual C++ components are missing, they will be installed too. Install now?", "Установить голос для озвучивания?": "Install a voice for reading aloud?", "Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?": "Reading aloud needs the Piper voice \"{voice}\". It runs on your computer. Download and install it now?", "Разрешить доступ к микрофону?": "Allow microphone access?", "Kernel AI использует микрофон только пока вы записываете голос. Запись обрабатывается на вашем компьютере и никуда не отправляется.": "Kernel AI uses the microphone only while you are recording. The recording is processed on your computer and is not sent anywhere.", "Нет доступа к микрофону": "No microphone access", "Система запретила доступ к микрофону. Откройте Параметры Windows → Конфиденциальность → Микрофон, разрешите доступ приложениям и попробуйте снова.": "The system blocked microphone access. Open Windows Settings → Privacy → Microphone, allow access for apps, and try again.", "Не удалось запустить установку.": "Couldn't start the installation.", "Готово": "Done", "Не удалось установить": "Installation failed", "Ollama установлена": "Ollama installed", "Whisper установлен": "Whisper installed", "Голос установлен": "Voice installed", "Модель {name} установлена": "Model {name} installed", "Загрузка модели {name}": "Downloading model {name}", "Установка Whisper…": "Installing Whisper…", "Устанавливаю голос…": "Installing the voice…", "Подготавливаю распознавание речи…": "Preparing speech recognition…", "Whisper установлен. Нажмите микрофон ещё раз.": "Whisper is installed. Press the microphone again.", "Не удалось установить Whisper: {e}": "Could not install Whisper: {e}", "Не удалось установить голос: {e}": "Could not install the voice: {e}", "Ошибка установки: {e}": "Installation error: {e}", "Готовлю озвучивание…": "Preparing speech…"};
Object.assign(EN,{"Удалить сообщение?":"Delete message?","Сообщение и ответ модели на него будут удалены.":"The message and the model's reply to it will be deleted.","Сообщение будет удалено.":"The message will be deleted.","Это последнее сообщение, поэтому чат тоже будет удалён.":"This is the last message, so the chat will be deleted too.","Сообщение удалено":"Message deleted","Не удалось удалить сообщение":"Couldn't delete the message","Изменить сообщение?":"Edit message?","Сообщения после него будут удалены, когда вы отправите изменённый текст.":"The messages after it will be removed once you send the edited text.","Изображение":"Image","Открыть изображение":"Open image"});
Object.assign(EN,{"Версия для разработчиков":"Developer version","Для разработчиков":"Developer tools","Тестирование чата":"Chat testing","Тестовый ответ без модели":"Mock replies without a model","Сообщения сохраняются в чатах, Ollama не вызывается. Подходит для проверки интерфейса и истории.":"Messages are saved in chats without calling Ollama. Useful for testing the interface and history.","Задержка ответа":"Reply delay","Проверка отображения постепенной генерации.":"Test the streaming reply display.","Без задержки":"No delay","Шаблон тестового ответа":"Mock reply template","Оставьте пустым, чтобы получить эхо-ответ с текстом сообщения.":"Leave empty to echo the message text.","Имитировать ошибку генерации":"Simulate a generation error","Проверяет, как чат показывает ошибку и возвращает поле ввода в рабочее состояние.":"Check how the chat displays an error and recovers the input.","Имитировать отключённую Ollama":"Simulate Ollama offline","Проверяет индикатор и предложение установить Ollama. Нажатие «Установить» запускает настоящую установку. Тестовый чат продолжит работать.":"Tests the connection indicator and install prompt. Clicking Install starts the real installer. Mock chat keeps working.","Диагностика":"Diagnostics","Состояние приложения":"App status","Скопировать версию, пути, статус Ollama, число чатов и сведения о каталоге моделей.":"Copy version, paths, Ollama status, chat count, and model catalogue details.","Скопировать диагностику":"Copy diagnostics","Тестовые параметры":"Mock settings","Вернуть параметры этой вкладки к исходным значениям.":"Restore this tab's default settings.","Сбросить":"Reset","Без Ollama":"Without Ollama","Тестовый ответ без Ollama.":"Mock reply without Ollama.","Тестовая ошибка генерации (режим разработчика).":"Simulated generation error (developer mode).","Режим разработчика: тестовый ответ":"Developer mode: mock reply","Не удалось сохранить тестовый параметр: {e}":"Couldn't save mock setting: {e}","Не удалось обновить список моделей: {e}":"Couldn't refresh the model list: {e}","Диагностика скопирована":"Diagnostics copied","Не удалось скопировать диагностику: {e}":"Couldn't copy diagnostics: {e}","Тестовые параметры сброшены":"Mock settings reset","Не удалось сбросить тестовые параметры: {e}":"Couldn't reset mock settings: {e}"});
Object.assign(EN,{"Своя…":"Custom…","Задержка (мс)":"Delay (ms)","Готовые":"Presets","Проверка отображения постепенной генерации.":"Check how the reply appears after a delay.","Проверка уведомлений":"Notification testing","Вызвать уведомление":"Show a notification","Показывает стандартное всплывающее уведомление приложения.":"Shows the app's standard toast notification.","Показать":"Show","Уведомление":"Notification","Редактирование сообщения":"Editing message","Отменить изменение":"Cancel edit","Не удалось применить изменение. Исходный чат восстановлен.":"Couldn't apply the edit. The original chat was restored."});
Object.assign(EN,{"Пауза перед появлением всего тестового ответа.":"Pause before the full mock reply appears.","100 мс":"100 ms","200 мс":"200 ms","300 мс":"300 ms","500 мс":"500 ms","700 мс":"700 ms","1 сек":"1 sec","1,5 сек":"1.5 sec","2 сек":"2 sec","3 сек":"3 sec","5 сек":"5 sec","10 сек":"10 sec","Текст уведомления":"Notification text"});
Object.assign(EN,{"Кастомизация":"Customization","Файл «{name}» превышает безопасный предел {size}.":"File “{name}” exceeds the safe limit of {size}.","Общий размер вложений превышает безопасный предел {size}.":"Total attachment size exceeds the safe limit of {size}."});
Object.assign(EN,{"Имитация установки":"Installation simulation","Название задачи":"Task title","Текст будет показан в существующей карточке прогресса сверху. Скачивания и установщики не запускаются.":"Text appears in the existing progress card at the top. No download or installer runs.","Длительность":"Duration","Время до выбранного результата.":"Time until the selected result.","секунд":"seconds","Исход":"Outcome","Задаёт финальное состояние карточки.":"Sets the final state of the progress card.","Успех":"Success","Ошибка":"Failure","Текст при успехе":"Success text","Название карточки после завершения.":"Card title after completion.","Текст при ошибке":"Failure text","Название карточки и уведомления при сбое.":"Card and notification text on failure.","Неопределённый прогресс":"Indeterminate progress","Показывает анимацию загрузки без процентов.":"Shows a loading animation without a percentage.","Управление":"Controls","Имитировать завершение или остановить задачу вручную.":"Simulate completion or stop the task manually.","Начать имитацию":"Start simulation","Загрузка тестового компонента":"Loading test component","Тестовая установка завершена":"Test installation completed","Ошибка тестовой установки":"Test installation failed","Сначала дождитесь завершения другой задачи.":"Wait for the other task to finish first.","Имитация установки остановлена":"Installation simulation stopped"});
let lang="ru";
function tr(ru,vars){
  let s=(lang==="en"&&EN[ru]!==undefined)?EN[ru]:ru;
  if(vars)s=s.replace(/\{(\w+)\}/g,(m,k)=>vars[k]!==undefined?vars[k]:m);
  return s;
}
Object.assign(EN,{"Закрыть приложение?":"Close the app?","Текст черновика сохранён. Прикреплённые файлы и текущая генерация не сохраняются. Закрыть?":"Your draft text is saved. Attached files and the current response will not be saved. Close?","Продолжить работу":"Keep working","Показать ещё":"Show more","Открыть всю историю":"Open full history","Восстановить":"Restore","Дождитесь обработки вложений.":"Wait for the attachments to finish processing.","Удаление модели":"model deletion","перемещение окна":"window movement","Не удалось выполнить действие: {e}":"Couldn't complete the action: {e}","Не удалось сохранить настройку: {e}":"Couldn't save the setting: {e}"});
/* texts that come from the Python side */
Object.assign(EN,{
  "Тестовые модели в меню чата":"Test models in the chat menu",
  "Показывает Qwen и Tema Q, когда нет установленных моделей.":"Shows Qwen and Tema Q when no models are installed."
});
Object.assign(EN,{"Проверка соединения":"Connection testing","Нет моделей — откройте «":"No models — open “"});
Object.assign(EN,{"＋ Добавить модель":"＋ Add model","Настройки текущего чата":"Current chat settings","Громкость озвучивания":"Speech volume","Показать подробности":"Show details","Скрыть подробности":"Hide details"});
Object.assign(EN,{"Прикрепить файл":"Attach a file","Выберите тип файла":"Choose a file type","Изображения":"Images","Фотографии и другие картинки":"Photos and other images","PDF-документ":"PDF document","Документы PDF":"PDF documents","Документ Word":"Word document","Файлы DOCX":"DOCX files","Текст и код":"Text and code","TXT, CSV, JSON и исходный код":"TXT, CSV, JSON, and source code","Все файлы":"All files","Любой формат файла":"Any file format","{name}: файл больше 10 МБ.":"{name}: file is larger than 10 MB.","Суммарный размер вложений не должен превышать 20 МБ.":"Attachments must not exceed 20 MB in total."});
function trb(s){
  if(lang!=="en"||!s)return s;
  if(EN[s]!==undefined)return EN[s];
  return s.replace(/ из /g," of ").replace(/ГБ/g,"GB").replace(/МБ/g,"MB").replace(/Мбит\/с/g,"Mbit/s").replace(/осталось/g,"left");
}
const CYR=/[А-Яа-яЁё]/;
const I18N_ATTRS=["placeholder","title","aria-label","data-tip"];
Object.assign(EN,{"Подпись статуса":"Status caption","Текст «Ollama подключена» рядом с индикатором.":"The “Ollama connected” text next to the indicator.","Положение индикатора":"Indicator position","В свёрнутой панели индикатор всегда по центру.":"In the collapsed panel the indicator is always centred.","Слева":"Left","По центру":"Centre","Справа":"Right"});
function translateDom(root){
  root=root||document.body;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode(n){
    const p=n.parentElement;
    if(!p||p.closest("script,style,[data-no-i18n]"))return NodeFilter.FILTER_REJECT;
    return (n.__ru!==undefined||(n.nodeValue.trim()&&CYR.test(n.nodeValue)))?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;
  }});
  const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
  nodes.forEach(n=>{
    if(n.__ru===undefined)n.__ru=n.nodeValue;
    const key=n.__ru.trim();
    const out=(lang==="en"&&EN[key]!==undefined)?n.__ru.replace(key,()=>EN[key]):n.__ru;
    if(n.nodeValue!==out)n.nodeValue=out;
  });
  root.querySelectorAll("[placeholder],[title],[aria-label],[data-tip]").forEach(el=>{
    I18N_ATTRS.forEach(a=>{
      if(!el.hasAttribute(a))return;
      const store=el.__ruAttr||(el.__ruAttr={});
      if(store[a]===undefined){const v=el.getAttribute(a);if(!CYR.test(v))return;store[a]=v}
      const key=store[a].trim();
      el.setAttribute(a,(lang==="en"&&EN[key]!==undefined)?EN[key]:store[a]);
    });
  });
}
function setLanguage(next){
  lang=next==="en"?"en":"ru";
  document.documentElement.lang=lang;
  appearance.languageChanged();
  translateDom(document.body);
  if(!state.bootstrap)return;
  renderSidebar();setSendState(viewingGeneration());
  syncModelSelect();renderModels();renderHistory();renderSidebarChats();
  setView(state.currentView||"chat");updateConnection();updateVoiceReadyText();renderTasks();
}
function updateConnection(){
  const o=(state.bootstrap&&state.bootstrap.ollama)||{};
  $("connectionDot").classList.toggle("online",!!o.running);
  $("connectionText").textContent=o.running?tr("Ollama подключена"):tr("Ollama не запущена");
}
function setWindowMaximized(maximized){
  const button=$("windowMaximize"),label=maximized?tr("Восстановить"):tr("Развернуть");
  button.textContent=maximized?"❐":"□";button.dataset.tip=label;button.setAttribute("aria-label",label);
}
async function toggleWindowSize(){
  try{setWindowMaximized(!!(await api().toggle_maximize()))}
  catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
}
function refreshStartupData(){
  if(!api()||!state.bootstrap)return;
  api().get_chats().then(chats=>{
    // A history_changed event may arrive first if the user starts a chat immediately.
    if(!state.startupChatsUpdated){
      state.chats=chats||[];renderSidebarChats();renderHistory();
    }
  }).then(()=>api().get_history_status()).then(status=>{
    if(status&&status.error)toast(tr("Файл истории повреждён или недоступен. Запись отключена, чтобы сохранить исходные данные."));
  }).catch(()=>{});
  api().get_models().then(models=>{
    state.models=models||[];syncModelSelect();renderModels();
  }).catch(()=>{});
  api().get_voice_status().then(status=>{
    if(state.bootstrap.voice)state.bootstrap.voice.ready=!!(status&&status.ready);
    updateVoiceReadyText();
  }).catch(()=>{});
}
async function refreshConnection(){
  if(!api()||!state.bootstrap)return;
  try{
    const status=await api().get_connection_status();
    if(state.bootstrap.ollama)state.bootstrap.ollama.running=!!status.running;
    updateConnection();
  }catch(e){/* status refresh is best-effort; do not interrupt the interface */}
}
function updateVoiceReadyText(){
  const v=(state.bootstrap&&state.bootstrap.voice)||{};
  $("voiceReadyText").textContent=v.ready?tr("Whisper готов к работе."):tr("При первом использовании компоненты будут скачаны.");
}
function sizeMb(n){return n+" "+(lang==="en"?"MB":"МБ")}

/* ---------- install progress card (top bar) ---------- */
const tasks=new Map();const taskTimers={};
Object.assign(EN,{"Загрузка отменена":"Download cancelled","Имитация установки остановлена":"Installation simulation stopped"});
function taskSet(id,patch){
  if(tasks.get(id)?.state!=="run")clearTaskResults();
  const cur=tasks.get(id)||{id,state:"run",expanded:false,progress:null,title:()=>"",doneTitle:()=>tr("Готово"),ts:0};
  Object.assign(cur,patch,{ts:Date.now()});
  clearTimeout(taskTimers[id]);tasks.set(id,cur);renderTasks();
}
function discardTask(id){
  clearTimeout(taskTimers[id]);
  delete taskTimers[id];
  tasks.delete(id);
  transferSamples.delete(id);
}
function clearTaskResults(){
  for(const [id,task] of tasks)if(task.state!=="run")discardTask(id);
}
function removeTask(id){
  discardTask(id);
  renderTasks();
}
function keepTaskResult(id,state,details){
  const task=tasks.get(id);if(!task)return;
  if(task.state!=="run")return;
  clearTaskResults();
  Object.assign(task,details,{state,expanded:false,ts:Date.now()});
  if(state==="cancelled"){
    const resultId=task.id;
    taskTimers[resultId]=setTimeout(()=>removeTask(resultId),2400);
  }
  renderTasks();
}
function taskEnd(id,ok,error=null){
  if(!ok){
    keepTaskResult(id,"error",{error:error||tr("Не удалось установить")});
    return;
  }
  const cur=tasks.get(id);if(!cur||cur.state!=="run")return;
  clearTaskResults();
  clearTimeout(taskTimers[id]);
  Object.assign(cur,{state:"done",progress:1,transfer:"",ts:Date.now()});
  taskTimers[id]=setTimeout(()=>removeTask(id),2400);
  renderTasks();
}
/* Live download details for the progress card: bytes, speed and time left.
   Speed is smoothed from consecutive samples when the backend does not send it. */
const transferSamples=new Map();
function transferDetails(id,data={}){
  const now=performance.now();
  const prev=transferSamples.get(id);
  const progress=Number.isFinite(data.progress)?Math.max(0,Math.min(1,data.progress)):null;
  const downloaded=Number.isFinite(data.downloaded)&&data.downloaded>=0?data.downloaded:null;
  const total=Number.isFinite(data.total)&&data.total>0?data.total:null;
  let speed=Number.isFinite(data.speedBps)&&data.speedBps>0?data.speedBps:null;
  let eta=Number.isFinite(data.etaSeconds)&&data.etaSeconds>=0?data.etaSeconds:null;
  let rate=prev?.rate||0;
  if(prev&&now-prev.t>=400){
    let instant=null;
    if(downloaded!=null&&prev.bytes!=null&&downloaded>=prev.bytes)instant=(downloaded-prev.bytes)/((now-prev.t)/1000);
    else if(progress!=null&&prev.progress!=null&&progress>=prev.progress)instant=(progress-prev.progress)/((now-prev.t)/1000);
    if(instant!=null&&instant>0)rate=rate?rate*0.65+instant*0.35:instant;
  }
  transferSamples.set(id,{t:now,bytes:downloaded,progress,rate});
  if(speed==null&&downloaded!=null&&rate>0)speed=rate;
  if(eta==null){
    if(progress!=null&&progress<1&&downloaded==null&&rate>0)eta=(1-progress)/rate;
    else if(total!=null&&downloaded!=null&&speed>0)eta=(total-downloaded)/speed;
  }
  const bits=[];
  if(downloaded!=null&&total!=null)bits.push(`${formatTransferBytes(downloaded)} / ${formatTransferBytes(total)}`);
  if(speed>0)bits.push(`${tr("Скорость")}: ${formatTransferSpeed(speed)}`);
  if(eta!=null)bits.push(`${tr("Осталось")}: ${formatTransferEta(eta)}`);
  return bits.join(" · ");
}
async function requestInstallation(id,start){
  try{
    const result=await start();
    if(result?.ok)return true;
    taskEnd(id,false,trb(result?.error)||tr("Не удалось запустить установку."));
  }catch(error){
    taskEnd(id,false,error.message||String(error));
  }
  return false;
}
const ICON_CHEVRON='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
/* the card "opens" when the first task appears and "closes" when the last one is gone (CSS does the animation) */
let taskCloseTimer=0;
function fitCrumbToTask(){   // the page title never hides: it only shortens (with an ellipsis) if the card needs the room
  const bar=document.querySelector(".topbar"),slot=$("taskSlot");if(slot.hidden)return;
  bar.style.setProperty("--task-room",Math.max(0,slot.getBoundingClientRect().left-bar.querySelector(".crumb").getBoundingClientRect().left-8)+"px");
}
window.addEventListener("resize",fitCrumbToTask);
function setTaskSlotOpen(open){
  const slot=$("taskSlot"),bar=document.querySelector(".topbar");
  clearTimeout(taskCloseTimer);
  if(open){
    if(slot.hidden){slot.hidden=false;void slot.offsetWidth}   // render the closed state first, so the opening can animate
    fitCrumbToTask();bar.classList.add("has-task");slot.classList.add("is-open");
  }else if(!slot.hidden){
    slot.classList.remove("is-open");
    taskCloseTimer=setTimeout(()=>{slot.hidden=true;bar.classList.remove("has-task")},460);
  }
}
function renderTasks(){
  const slot=$("taskSlot"),list=[...tasks.values()];
  if(!list.length){setTaskSlotOpen(false);return}
  const running=list.filter(x=>x.state==="run");
  const results=list.filter(x=>x.state==="error"||x.state==="cancelled");
  const cur=(running.length?running:results.length?results:list).sort((a,b)=>b.ts-a.ts)[0];
  const failed=cur.state==="error";
  const cancelled=cur.state==="cancelled";
  const dismissible=failed;
  const cancel=$("taskCancel");
  if(!cancel.firstElementChild)cancel.innerHTML=ICON_X;
  const canCancelPull=!!(api()&&api().cancel_model_pull);
  cancel.hidden=!dismissible&&(cur.state!=="run"||!cur.id.startsWith("model:")||!canCancelPull);
  const cancelLabel=tr(dismissible?"Закрыть":"Отмена");
  cancel.setAttribute("aria-label",cancelLabel);
  setTip(cancel,cancelLabel,{pos:"bottom"});
  cancel.onclick=()=>{if(dismissible)removeTask(cur.id);else if(cur.id.startsWith("model:"))cancelModelPull(cur.id.slice(6))};
  const toggle=$("taskDetailsToggle"),card=slot.querySelector(".task-card"),open=failed&&!!cur.expanded;
  if(!toggle.firstElementChild)toggle.innerHTML=ICON_CHEVRON;
  toggle.hidden=!failed;
  toggle.setAttribute("aria-label",tr(cur.expanded?"Скрыть подробности":"Показать подробности"));
  toggle.setAttribute("aria-expanded",String(open));
  $("taskDetailsBody").textContent=failed?[cur.title(),cur.error].filter(Boolean).join("\n"):"";
  card.classList.toggle("expanded",open);$("taskDetails").setAttribute("aria-hidden",String(!open));   // the details grow out of the card itself (CSS animates the height)
  toggle.onclick=()=>{cur.expanded=!cur.expanded;renderTasks()};
  setTaskSlotOpen(true);slot.dataset.state=cur.state;
  $("taskTitle").textContent=cur.state==="done"?cur.doneTitle():failed?tr("Не удалось установить"):cancelled?tr(cur.cancelTitle):cur.title();
  const pct=cur.progress!=null?Math.round(Math.max(0,Math.min(1,cur.progress))*100)+"%":"";
  const extra=running.length>1?"+"+(running.length-1):"";
  $("taskMeta").textContent=cur.state==="done"?"✓":cur.state==="error"?"!":[extra,pct].filter(Boolean).join(" · ");
  const fill=$("taskFill");
  fill.parentElement.classList.toggle("indeterminate",cur.state==="run"&&cur.progress==null);
  fill.style.width=cur.progress!=null?(Math.max(0,Math.min(1,cur.progress))*100)+"%":"";
  const transfer=$("taskTransfer"),transferText=cur.state==="run"?(cur.transfer||""):"";
  transfer.textContent=transferText;transfer.hidden=!transferText;
}

/* ---------- install flows: always ask first ---------- */
function confirmInstall(title,message,okText){
  return uiConfirm({title,message,confirmText:okText||tr("Установить"),cancelText:tr("Не сейчас")});
}
async function installOllamaFlow(skipAsk){
  if(!skipAsk){
    const ok=await confirmInstall(tr("Загрузить Ollama?"),tr("Kernel AI загрузит автономный движок Ollama в папку данных приложения. Он нужен для запуска моделей на компьютере."),tr("Загрузить Ollama"));
    if(!ok)return false;
  }
  taskSet("ollama",{title:()=>tr("Скачиваю Ollama…"),doneTitle:()=>tr("Ollama готова"),progress:null,state:"run"});
  return requestInstallation("ollama",()=>api().install_ollama());
}
async function pullModelFlow(id,source="catalog"){
  if(state.modelPullId){toast(tr("Загрузка другой модели уже выполняется."));return}
  const m=state.models.find(x=>x.id===id);
  const name=m?m.name:id;
  if(!state.bootstrap.ollama.installed){
    const go=await confirmInstall(tr("Сначала нужна Ollama"),tr("Чтобы скачивать модели, нужен движок Ollama. Загрузить его сейчас?"),tr("Загрузить Ollama"));
    if(go)await installOllamaFlow(true);
    return;
  }
  const size=m&&m.size?" ("+m.size+")":"";
  const ok=await confirmInstall(tr("Установить модель?"),tr("Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?",{name,size}));
  if(!ok)return;
  state.modelPullId=id;state.modelPullSource=source;state.modelProgressText[id]=tr("Подготовка загрузки…");renderModels();
  taskSet("model:"+id,{title:()=>tr("Загрузка модели {name}",{name}),doneTitle:()=>tr("Модель {name} установлена",{name}),progress:null,state:"run"});
  if(!await requestInstallation("model:"+id,()=>api().pull_model(id))){
    state.modelPullId=null;state.modelPullSource=null;delete state.modelProgressText[id];renderModels();
  }
}
async function cancelModelPull(id){
  if(state.modelPullId!==id)return;
  if(!api()||typeof api().cancel_model_pull!=="function")return;
  const card=[...document.querySelectorAll(".model-card")].find(el=>el.dataset.modelId===id);
  const button=card&&card.querySelector('[data-action="cancel-pull"]');
  if(button)button.disabled=true;
  try{
    const result=await api().cancel_model_pull(id);
    if(!result||!result.ok){if(button)button.disabled=false;toast((result&&result.error)||tr("Не удалось отменить загрузку."));return}
  }catch(e){if(button)button.disabled=false;toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
}
async function installWhisperFlow(){
  const base=/base/.test(state.settings.voice_quality||"");
  const ok=await confirmInstall(tr("Установить распознавание речи?"),tr("Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?",{size:sizeMb(base?140:470)}));
  if(!ok)return;
  taskSet("whisper",{title:()=>tr("Подготавливаю распознавание речи…"),doneTitle:()=>tr("Whisper установлен"),progress:null,state:"run"});
  await requestInstallation("whisper",()=>api().prepare_voice());
}
async function installVoiceFlow(voice,text){
  const ok=await confirmInstall(tr("Установить голос для озвучивания?"),tr("Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?",{voice:voice||""}));
  if(!ok)return;
  state.pendingSpeak=text;
  taskSet("tts",{title:()=>tr("Устанавливаю голос…"),doneTitle:()=>tr("Голос установлен"),progress:null,state:"run"});
  if(!await requestInstallation("tts",()=>api().prepare_tts()))state.pendingSpeak=null;
}

/* ---------- icons ---------- */
const ICON_SEND='<svg class="ico ico-fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.01 21 23 12 2.01 3 2 10l15 2-15 2z"/></svg>';
const ICON_STOP='<svg class="ico ico-fill" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
const ICON_EDIT='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>';
const ICON_TRASH='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
const ICON_X='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
const ICON_FILE='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5Z"/><path d="M14 2v6h6"/></svg>';
function setSendState(stop){
  const b=$("sendButton");b.classList.toggle("stop",stop);
  b.innerHTML=stop?ICON_STOP:ICON_SEND;const lbl=stop?tr("Остановить"):tr("Отправить");b.dataset.tip=lbl;b.removeAttribute("title");b.setAttribute("aria-label",lbl);
}

/* ---------- floating menus (custom dropdowns, chat menu) ---------- */
let floating=null;
function closeFloating(all=true){
  if(!floating)return;
  const f=floating;floating=f.parent;
  f.menu.remove();f.anchor.classList.remove("open");
  if(f.onClose)f.onClose();
  if(all&&floating)closeFloating();
}
function openFloating(anchor,menu,opts={}){
  const parent=opts.parent||null;
  if(!parent)closeFloating();
  document.body.append(menu);
  const r=opts.rect||anchor.getBoundingClientRect();
  if(opts.matchWidth)menu.style.minWidth=r.width+"px";
  menu.style.visibility="hidden";menu.style.left="0px";menu.style.top="0px";
  if(opts.side==="above")menu.style.maxHeight=Math.max(0,r.top-14)+"px";
  const mw=menu.offsetWidth,mh=menu.offsetHeight;
  let left,top;
  if(opts.side==="right"){
    const panel=anchor.closest("#chatOptions");
    if(panel){
      const offset=Math.max(0,panel.getBoundingClientRect().right+mw+14-innerWidth);
      panel.style.left=Math.max(8,panel.offsetLeft-offset)+"px";
      left=panel.getBoundingClientRect().right+6;
    }else left=r.right+10;top=Math.max(8,Math.min(r.top,window.innerHeight-mh-8))}
  else if(opts.side==="above"){left=r.left;top=r.top-mh-6}
  else{left=opts.align==="right"?r.right-mw:r.left;top=r.bottom+6;if(top+mh>window.innerHeight-8)top=Math.max(8,r.top-mh-6)}
  left=Math.max(8,Math.min(left,window.innerWidth-mw-8));
  menu.style.left=left+"px";menu.style.top=top+"px";menu.style.visibility="";
  anchor.classList.add("open");
  floating={menu,anchor,parent,onClose:opts.onClose};
}
function menuKeys(menu){
  menu.addEventListener("keydown",e=>{
    if(e.key!=="ArrowDown"&&e.key!=="ArrowUp")return;
    e.preventDefault();
    const items=[...menu.querySelectorAll("button")];
    const i=items.indexOf(document.activeElement);
    const next=e.key==="ArrowDown"?(i+1)%items.length:(i<=0?items.length-1:i-1);
    items[next].focus();
  });
}
document.addEventListener("pointerdown",e=>{if(floating&&!floating.menu.contains(e.target)&&!floating.anchor.contains(e.target))closeFloating(!floating.parent?.menu.contains(e.target))});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&floating){e.preventDefault();const a=floating.anchor;closeFloating(false);a.focus()}});
window.addEventListener("resize",closeFloating);
document.addEventListener("scroll",e=>{if(floating&&!floating.menu.contains(e.target))closeFloating()},true);

/* ---------- custom select (replaces the native dropdown list) ---------- */
function enhanceSelect(sel,opts={}){
  if(sel.dataset.enhanced)return;
  sel.dataset.enhanced="1";
  const wrap=document.createElement("div");wrap.className="cselect"+(opts.wrapClass?" "+opts.wrapClass:"");
  const btn=document.createElement("button");btn.type="button";btn.className=opts.btnClass||"set-select cs-btn";
  btn.setAttribute("aria-haspopup","listbox");btn.setAttribute("aria-expanded","false");
  const label=document.createElement("span");label.className="cs-label";btn.append(label);
  if(opts.model){const icon=document.createElement("span");icon.className="model-picker-icon";icon.innerHTML='<svg viewBox="0 0 24 24" class="ico"><path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5"/></svg>';btn.prepend(icon)}
  sel.classList.remove("set-select");sel.classList.add("cs-native");sel.tabIndex=-1;sel.setAttribute("aria-hidden","true");
  sel.parentNode.insertBefore(wrap,sel);wrap.append(btn,sel);
  const update=()=>{const o=sel.options[sel.selectedIndex];label.textContent=o?o.textContent:"";if(opts.model)updateModelTrigger();if(opts.pulse)btn.classList.toggle("is-empty",!desc.get.call(sel))};
  const desc=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value");
  Object.defineProperty(sel,"value",{configurable:true,get(){return desc.get.call(this)},set(v){desc.set.call(this,v);update()}});
  new MutationObserver(update).observe(sel,{childList:true,subtree:true,characterData:true});
  sel.addEventListener("change",update);
  update();
  const open=()=>{
    if(floating&&floating.anchor===btn){closeFloating();return}
    const menu=document.createElement("div");menu.className="float-menu"+(opts.menuClass?" "+opts.menuClass:"");menu.setAttribute("role","listbox");
    [...sel.options].forEach((o,i)=>{
      if(o.disabled)return;
      const it=document.createElement("button");it.type="button";
      const chosen=i===sel.selectedIndex;
      it.className="float-item"+(chosen?" selected":"");it.setAttribute("role","option");it.setAttribute("aria-selected",String(chosen));
      const t=document.createElement("span");t.textContent=o.textContent;it.append(t);
      it.onclick=()=>{closeFloating();if(sel.selectedIndex!==i){sel.selectedIndex=i;update();sel.dispatchEvent(new Event("change"))}btn.focus()};
      menu.append(it);
    });
    menuKeys(menu);
    openFloating(btn,menu,{side:sel.closest("#chatOptions")?"right":undefined,matchWidth:true,align:opts.align,onClose:()=>btn.setAttribute("aria-expanded","false")});
    btn.setAttribute("aria-expanded","true");
    const cur=menu.querySelector(".selected")||menu.firstElementChild;
    if(cur){cur.focus({preventScroll:true});cur.scrollIntoView({block:"nearest"})}
  };
  btn.onclick=open;
  btn.addEventListener("keydown",e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();open()}});
}

/* ---------- dialogs (replace browser confirm / prompt) ---------- */
function openModal({title,message="",input=null,confirmText=tr("Ок"),cancelText=tr("Отмена"),danger=false,hideCancel=false}){
  closeFloating();
  return new Promise(resolve=>{
    const prev=document.activeElement;
    const back=document.createElement("div");back.className="modal-backdrop";
    const box=document.createElement("div");box.className="modal";box.setAttribute("role","dialog");box.setAttribute("aria-modal","true");
    const h=document.createElement("h3");h.textContent=title;box.append(h);
    if(message){const p=document.createElement("p");p.textContent=message;box.append(p)}
    let field=null;
    if(input){
      field=document.createElement("input");field.className="modal-input";field.value=input.value||"";
      field.placeholder=input.placeholder||"";field.maxLength=input.maxLength||120;field.setAttribute("aria-label",title);box.append(field);
    }
    const actions=document.createElement("div");actions.className="modal-actions";
    const cancel=document.createElement("button");cancel.type="button";cancel.className="set-button";cancel.textContent=cancelText;
    const ok=document.createElement("button");ok.type="button";ok.className="set-button "+(danger?"danger":"primary");ok.textContent=confirmText;
    if(hideCancel)actions.append(ok);else actions.append(cancel,ok);box.append(actions);back.append(box);document.body.append(back);
    const finish=v=>{document.removeEventListener("keydown",onKey,true);back.remove();if(prev&&prev.focus)prev.focus();resolve(v)};
    const accept=()=>finish(field?field.value:true);
    const reject=()=>finish(field?null:false);
    function onKey(e){
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();reject();return}
      if(e.key==="Enter"&&field&&document.activeElement===field){e.preventDefault();accept();return}
      if(e.key==="Tab"){
        const f=[...box.querySelectorAll("input,button")];const i=f.indexOf(document.activeElement);
        e.preventDefault();f[(i+(e.shiftKey?-1:1)+f.length)%f.length].focus();
      }
    }
    document.addEventListener("keydown",onKey,true);
    back.addEventListener("pointerdown",e=>{if(e.target===back)reject()});
    cancel.onclick=reject;ok.onclick=accept;
    if(field){field.focus();field.select()}else (danger&&!hideCancel?cancel:ok).focus();
  });
}
const uiConfirm=opts=>openModal(opts);
async function uiPrompt(opts){const v=await openModal({...opts,input:{value:opts.value,placeholder:opts.placeholder}});return v===null?null:v.trim()}

/* ---------- chat actions (sidebar and history share them) ---------- */
async function renameChat(chat){
  const name=await uiPrompt({title:tr("Переименовать чат"),value:chat.title||"",placeholder:tr("Название чата"),confirmText:tr("Сохранить")});
  if(!name||name===chat.title)return;
  let r=null;
  try{r=await api().rename_chat(chat.id,name)}catch(e){r={ok:false,error:(e&&e.message)||String(e)}}
  if(r&&r.ok){state.chats=await api().get_chats();renderHistory();renderSidebarChats();toast(tr("Название изменено"))}
  else toast((r&&r.error)||tr("Не удалось переименовать чат"));
}
async function deleteChat(chat){
  if(state.sendPending)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  const ok=await uiConfirm({title:tr("Удалить чат?"),message:tr("«{title}» будет удалён без возможности восстановления.",{title:chat.title||tr("Новый чат")}),confirmText:tr("Удалить"),danger:true});
  if(!ok)return;
  let r=null;
  try{r=await api().delete_chat(chat.id)}catch(e){r={ok:false,error:(e&&e.message)||String(e)}}
  /* the success message is shown only when the backend confirms that the history file was really rewritten */
  if(!r||!r.ok){toast((r&&r.error)||tr("Не удалось удалить чат"));return}
  if(state.genChatId===chat.id)abandonGeneration();
  if(state.chatId===chat.id){
    cancelMessageEdit();
    state.attachments.forEach(a=>{if(a.preview?.startsWith("blob:"))URL.revokeObjectURL(a.preview)});
    resetToNewChat();
  }
  discardChatDraft(chat.id);
  state.chats=state.chats.filter(item=>item.id!==chat.id);
  renderHistory();renderSidebarChats();
  toast(tr("Чат удалён"));
}
/* the generation of a chat that no longer exists: forget it, late events from the backend are ignored by task_id */
function abandonGeneration(){
  state.taskId=null;state.generating=false;state.genChatId=null;state.liveRaw="";state.liveBody=null;state.liveWrap=null;
  setSendState(false);
}
/* true only while the chat on screen is the chat that is being generated */
function viewingGeneration(){return !!state.generating&&!!state.genChatId&&state.chatId===state.genChatId}
/* after switching to the generating chat the live bubble has to be rebuilt from the text received so far */
function restoreLiveBubble(){
  state.liveBody=null;state.liveWrap=null;
  if(!viewingGeneration())return;
  const m=appendMessage("assistant","",{},state.history.length,true);
  if(state.liveRaw){m.body.dataset.raw=state.liveRaw;m.body.innerHTML=markdown(state.liveRaw)}
  else m.body.innerHTML=`<span class="typing">${tr("Думаю…")}</span>`;
  state.liveBody=m.body;state.liveWrap=m.wrap;
  $("chatScroll").scrollTop=$("chatScroll").scrollHeight;
}
function openChatMenu(anchor,chat){
  if(floating&&floating.anchor===anchor){closeFloating(false);return}
  const fromPopup=!!floating&&floating.menu.contains(anchor);
  const anchorRect=fromPopup?anchor.getBoundingClientRect():null;
  const menuAnchor=anchor;
  const menu=document.createElement("div");menu.className="float-menu";menu.setAttribute("role","menu");
  const item=(label,icon,cls,fn)=>{
    const b=document.createElement("button");b.type="button";b.className="float-item "+cls;b.setAttribute("role","menuitem");
    b.innerHTML=icon+"<span></span>";b.lastChild.textContent=label;b.onclick=()=>{closeFloating();fn()};return b;
  };
  menu.append(item(tr("Переименовать"),ICON_EDIT,"",()=>renameChat(chat)),item(tr("Удалить"),ICON_TRASH,"danger",()=>deleteChat(chat)));
  menuKeys(menu);
  openFloating(menuAnchor,menu,fromPopup?{side:"right",rect:anchorRect,parent:floating}:{align:"right"});
  menu.firstElementChild.focus({preventScroll:true});
}

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
function safe(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function renderTableBlock(lines) {
  const parseRow = row => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
  const headers = parseRow(lines[0]);
  const bodyRows = lines.slice(2).map(parseRow);
  const ths = headers.map(h => `<th>${h}</th>`).join("");
  const trs = bodyRows.map(r => `<tr>${headers.map((_, i) => `<td>${r[i] ?? ""}</td>`).join("")}</tr>`).join("");
  return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}
function markdown(text) {
  let s = safe(String(text ?? "").replace(/\u0000/g, ""));
  const blocks = [];
  const hold = html => { blocks.push(html); return `\u0000BLOCK${blocks.length - 1}\u0000`; };

  s = s.replace(/&lt;think&gt;([\s\S]*?)&lt;\/think&gt;/gi, (_, inner) => {
    const body = inner.trim();
    if (!body) return "";
    return hold(`<details class="think-block"><summary>${safe(tr("Размышления"))}</summary><div class="think-block-body">${body}</div></details>`);
  });

  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_, langLabel, code) => {
    const title = langLabel ? safe(langLabel) : safe(tr("Код"));
    return hold(`<div class="code-block"><div class="code-block-head"><span>${title}</span><button type="button" class="code-copy-btn">${safe(tr("Копировать"))}</button></div><pre><code>${code.replace(/^\n+|\n+$/g, "")}</code></pre></div>`);
  });

  s = s.replace(/^### (.+)$/gm, '<h3>$1</h3>').replace(/^## (.+)$/gm, '<h2>$1</h2>').replace(/^# (.+)$/gm, '<h1>$1</h1>');
  s = s.replace(/^\s*(?:[-*_]){3,}\s*$/gm, '<hr>');
  s = s.replace(/(?:^&gt; .+(?:\n|$))+/gm, block => {
    const inner = block.replace(/^&gt; ?/gm, "").trim().replace(/\n/g, "<br>");
    return hold(`<blockquote>${inner}</blockquote>`);
  });

  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  s = s.replace(/(?:^|\n)((?:\|.+\|\n\|[\s:|-]+\|\n(?:\|.+\|\n?)+))/g, (_, tbl) => {
    const lines = tbl.trim().split("\n");
    return "\n" + hold(renderTableBlock(lines));
  });

  s = s.replace(/(?:^|\n)((?:(?:[-*] |\d+\. ).+(?:\n|$))+)/g, (_, block) => {
    const items = block.trim().split("\n");
    const ordered = /^\d+\. /.test(items[0]);
    if (!items.every(line => ordered ? /^\d+\. /.test(line) : /^[-*] /.test(line))) return "\n" + block;
    const tag = ordered ? "ol" : "ul";
    return `\n<${tag}>${items.map(line => `<li>${line.replace(/^(?:[-*] |\d+\. )/, "")}</li>`).join("")}</${tag}>`;
  });
  s = s.split(/\n{2,}/).map(part => {
    const trimmed = part.trim();
    if (!trimmed) return "";
    if (/^\u0000BLOCK\d+\u0000$/.test(trimmed)) return trimmed;
    if (/^(<h[1-3]>|<li>|<hr>)/.test(trimmed)) return trimmed;
    return `<p>${part.replace(/\n/g, '<br>')}</p>`;
  }).join('');
  return s.replace(/\u0000BLOCK(\d+)\u0000/g, (_, i) => blocks[Number(i)]);
}
function setView(name) {
  closeChatOptions();
  const previousView=state.currentView;
  if(previousView==="settings"&&name!=="settings")clearUpdateStatus();
  state.currentView = name;
  if((previousView==="chat")!==(name==="chat"))renderSidebarChats();
  $("modelPicker").hidden = name !== "chat";
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`view-${name}`));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  const titles = {chat:"Чат",models:"Модели",history:"История",settings:"Настройки"};
  $("pageTitle").textContent=tr(titles[name]);
  if(name==="history") renderHistory();
  if(name==="models") renderModels();
  if(name==="settings") syncSegmented(true);
  document.querySelectorAll(".nav-menu .nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  closeNavMenu();
}
/* ---------- chat view layout ----------
   empty chat  -> greeting + input in the centre (class "is-empty" on #view-chat)
   chat started -> messages + the same input at the bottom
   The input is never recreated: only the class changes. When the layout flips while the chat is on screen,
   the centre composition and the input fade out (LAYOUT_FADE_OUT), the class is switched while they are invisible,
   then they fade in at the new place (LAYOUT_FADE_IN). Opacity only, so the move itself is never seen. 90 + 100 = ~190 ms. */
const LAYOUT_FADE_OUT=90,LAYOUT_FADE_IN=100;
let layoutToken=0,layoutQueued=false,layoutAnimatable=false,layoutPending=null;
/* Draft text and attachment chips belong to the input, so they are replaced at the moment the layout flips
   (while the input is invisible), never earlier. Only the newest job matters. */
let composerSwap=null;
function flushComposerSwap(){const job=composerSwap;composerSwap=null;if(job)job()}
function deferComposerSwap(job){composerSwap=job;syncChatLayout()}
function syncChatLayout(){
  const view=$("view-chat");
  /* decided by the first call of the current task: if the chat tab is hidden right now (we come from History / Settings), no animation */
  if(!layoutQueued){layoutQueued=true;layoutAnimatable=view.classList.contains("active")&&!document.body.classList.contains("booting");
    /* wait until the whole task has finished, so that several DOM changes in a row give one decision from the final state */
    queueMicrotask(()=>{layoutQueued=false;applyChatLayout(!$("messages").children.length,layoutAnimatable)})}
}
function applyChatLayout(empty,animate){
  const view=$("view-chat");
  const area=view.querySelector(".composer-area");
  /* In glass mode the input must keep its own opacity: an element with opacity < 1 becomes a backdrop root, so the blur
     behind the glass disappears until the animation ends and the surface "pops in" after its buttons.
     Fade only what lies on the glass instead. */
  const glass=document.body.dataset.frost==="on";
  const parts=glass?[$("welcome"),...area.querySelectorAll(":scope>:not(.composer),.composer>*")]:[$("welcome"),area];
  if(layoutPending!==null&&layoutPending===empty)return; /* the same flip is already on its way */
  const token=++layoutToken;layoutPending=null;
  parts.forEach(el=>el.getAnimations().forEach(a=>a.cancel()));
  const set=()=>{view.classList.toggle("is-empty",empty);flushComposerSwap()};
  if(view.classList.contains("is-empty")===empty||!animate){set();return}
  layoutPending=empty;
  const out=parts.map(el=>el.animate([{opacity:1},{opacity:0}],{duration:LAYOUT_FADE_OUT,easing:"ease-out",fill:"forwards"}));
  setTimeout(()=>{
    if(token!==layoutToken)return;
    layoutPending=null;set();
    parts.forEach(el=>el.animate([{opacity:0},{opacity:1}],{duration:LAYOUT_FADE_IN,easing:"ease-in"}));
    out.forEach(a=>a.cancel());
  },LAYOUT_FADE_OUT);
}
function renderWelcome() {
  $("messages").innerHTML = "";
  state.history.forEach((m,i)=>appendMessage(m.role,m.content||"",m,i,false));
  $("chatScroll").scrollTop=$("chatScroll").scrollHeight;
  syncChatLayout();
}
function appendMessage(role, content, data={}, index=-1, live=true) {
  const message=createMessage(role,content,data,index);
  if(!live)message.wrap.style.animation="none";
  $("messages").append(message.wrap);
  if(live){$("chatScroll").scrollTop=$("chatScroll").scrollHeight;syncChatLayout()}
  return message;
}
/* ---------- icon-only buttons under messages ---------- */
const MSG_ICONS={
  copy:'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>',
  speak:'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>',
  retry:'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>'
};
function msgIconButton(icon,label,fn){
  const b=document.createElement("button");b.type="button";b.className="msg-icon";b.innerHTML=MSG_ICONS[icon];
  b.setAttribute("aria-label",label);b.dataset.tip=label;b.dataset.tipAlways="";b.dataset.tipPos="top";
  b.onclick=fn;return b;
}
async function copyText(text){
  if(await copyViaApi(text))toast(tr("Скопировано"));
  else toast(tr("Не удалось скопировать"));
}
function createMessage(role, content, data={}, index=-1) {
  const wrap=document.createElement("div"); wrap.className=`message ${role}`;
  const avatar=document.createElement("div"); avatar.className="message-avatar"; avatar.textContent=role==="user"?tr("Я"):"K";
  const main=document.createElement("div"); main.className="message-main";
  const body=document.createElement("div"); body.className="message-content"; body.innerHTML=role==="assistant"?markdown(content):safe(content).replace(/\n/g,"<br>");
  if(role==="user" && data.images?.length){
    const box=document.createElement("div");box.className="message-images";
    data.images.forEach((b64,i)=>{
      const nm=(data.image_names||[])[i]||tr("Изображение");
      const t=document.createElement("button");t.type="button";t.className="msg-thumb";t.setAttribute("aria-label",tr("Открыть изображение")+": "+nm);
      const im=document.createElement("img");im.src=imageSrc(b64);im.alt=nm;im.draggable=false;t.append(im);
      t.onclick=()=>openImageViewer(im.src,nm);box.append(t);
    });
    body.prepend(box);
  }else if(role==="user" && data.image_names?.length) data.image_names.forEach(n=>{const f=document.createElement("span");f.className="message-file";f.textContent="▧ "+n;body.append(f)});
  if(role==="user" && data.files?.length) data.files.forEach(n=>{const f=document.createElement("span");f.className="message-file";f.textContent="▤ "+n.name;body.append(f)});
  main.append(body);
  const actions=document.createElement("div"); actions.className="message-actions";
  if(role==="assistant"){
    const copy=msgIconButton("copy",tr("Копировать"),()=>copyText(state.history[index]?.content??state.liveRaw??content));
    const speak=msgIconButton("speak",tr("Озвучить"),()=>speakText(state.history[index]?.content??state.liveRaw??content,speak));
    const regen=msgIconButton("retry",tr("Повторить"),()=>openRegenMenu(regen,index));
    actions.append(copy,speak,regen);
  } else {
    const copy=msgIconButton("copy",tr("Копировать"),()=>copyText(content));
    const more=document.createElement("button");more.type="button";more.className="msg-dots";more.textContent="•••";
    more.setAttribute("aria-label",tr("Действия"));more.setAttribute("aria-haspopup","menu");
    more.dataset.tip=tr("Действия");more.dataset.tipAlways="";more.dataset.tipPos="top";
    more.onclick=e=>{e.stopPropagation();openMessageMenu(more,index)};
    actions.append(copy,more);
  }
  main.append(actions); wrap.append(avatar,main);
  return {body,wrap};
}
/* ---------- pictures: data URLs, in-app viewer ---------- */
function imageMime(b64){const h=String(b64).slice(0,12);if(h.startsWith("/9j/"))return"image/jpeg";if(h.startsWith("iVBOR"))return"image/png";if(h.startsWith("R0lGOD"))return"image/gif";if(h.startsWith("UklGR"))return"image/webp";if(h.startsWith("Qk"))return"image/bmp";return"image/png"}
function imageSrc(b64){return "data:"+imageMime(b64)+";base64,"+b64}
function openImageViewer(src,name){
  closeFloating();hideTip();
  const prev=document.activeElement;
  const back=document.createElement("div");back.className="lightbox";back.setAttribute("role","dialog");back.setAttribute("aria-modal","true");back.setAttribute("aria-label",name||tr("Изображение"));
  const stage=document.createElement("div");stage.className="lightbox-stage";
  const img=document.createElement("img");img.className="lightbox-img";img.src=src;img.alt=name||"";img.style.gridColumn="2";img.style.gridRow="1";img.draggable=false;
  const close=document.createElement("button");close.type="button";close.className="lightbox-close";close.innerHTML=ICON_X;
  close.setAttribute("aria-label",tr("Закрыть"));close.dataset.tip=tr("Закрыть");close.dataset.tipAlways="";close.dataset.tipPos="bottom";
  stage.append(img,close);back.append(stage);document.body.append(back);
  let closed=false;
  const finish=()=>{
    if(closed)return;closed=true;
    document.removeEventListener("keydown",onKey,true);hideTip();
    back.classList.add("closing");setTimeout(()=>back.remove(),150);
    if(prev&&prev.focus)prev.focus();
  };
  function onKey(e){
    if(e.key==="Escape"){e.preventDefault();e.stopPropagation();finish();return}
    if(e.key==="Tab"){e.preventDefault();close.focus()}
  }
  document.addEventListener("keydown",onKey,true);
  back.addEventListener("pointerdown",e=>{if(e.target===img||close.contains(e.target))return;finish()});
  close.onclick=finish;
  close.focus({preventScroll:true});
}
function attachmentsFromMessage(m){
  const out=[];
  (m.images||[]).forEach((b64,i)=>out.push({name:(m.image_names||[])[i]||"image",kind:"image",data:b64,preview:imageSrc(b64)}));
  (m.files||[]).forEach(f=>out.push({name:f.name||"file",kind:"file_text",text:f.content||""}));
  return out;
}
function menuItem(label,icon,cls,fn){
  const b=document.createElement("button");b.type="button";b.className="float-item "+cls;b.setAttribute("role","menuitem");
  b.innerHTML=icon+"<span></span>";b.lastChild.textContent=label;b.onclick=()=>{closeFloating();fn()};return b;
}
function openMessageMenu(anchor,index){
  if(floating&&floating.anchor===anchor){closeFloating();return}
  const menu=document.createElement("div");menu.className="float-menu";menu.setAttribute("role","menu");
  menu.append(menuItem(tr("Изменить"),ICON_EDIT,"",()=>editMessage(index)),menuItem(tr("Удалить"),ICON_TRASH,"danger",()=>deleteMessage(index)));
  menuKeys(menu);
  openFloating(anchor,menu,{align:"right"});
  menu.firstElementChild.focus({preventScroll:true});
}
async function deleteMessage(index){
  if(viewingGeneration()||state.sendPending)return;
  if(state.editingMessage)cancelMessageEdit();
  const m=state.history[index];if(!m)return;
  const pair=m.role==="user"&&state.history[index+1]&&state.history[index+1].role==="assistant";
  const rest=state.history.filter((_,i)=>i!==index&&!(pair&&i===index+1));
  let message=pair?tr("Сообщение и ответ модели на него будут удалены."):tr("Сообщение будет удалено.");
  if(!rest.length&&state.chatId)message+=" "+tr("Это последнее сообщение, поэтому чат тоже будет удалён.");
  const ok=await uiConfirm({title:tr("Удалить сообщение?"),message,confirmText:tr("Удалить"),danger:true});
  if(!ok)return;
  if(state.chatId){
    const r=await api().replace_chat_messages(state.chatId,rest);
    if(!r||!r.ok){toast((r&&r.error)||tr("Не удалось удалить сообщение"));return}
    if(r.deleted){state.chatId=null;state.chats=await api().get_chats();renderSidebarChats();renderHistory()}
  }
  state.history=rest;renderWelcome();toast(tr("Сообщение удалено"));
}
async function editMessage(index){
  if(state.generating||state.sendPending)return;
  const m=state.history[index];if(!m||m.role!=="user")return;
  if(state.editingMessage)cancelMessageEdit();
  state.editingMessage={index,chatId:state.chatId,previousText:$("promptInput").value,previousAttachments:state.attachments};
  state.attachments=attachmentsFromMessage(m);renderAttachments();
  $("promptInput").value=m.content||"";autoGrow();$("editModeBar").hidden=false;saveDraft();
  $("promptInput").focus();
}
function cancelMessageEdit(){
  const edit=state.editingMessage;if(!edit)return;
  state.attachments.forEach(a=>{if(a.preview&&a.preview.startsWith("blob:"))URL.revokeObjectURL(a.preview)});
  state.attachments=edit.previousAttachments||[];
  state.editingMessage=null;$("editModeBar").hidden=true;
  $("promptInput").value=edit.previousText||"";autoGrow();renderAttachments();saveDraft();
}
function modelChoices(){return state.models.filter(model=>model.installed)}
function defaultModelId(){const pool=modelChoices();const d=pool.find(m=>m.name===DEFAULT_MODEL_NAME);return d?d.id:(pool[0]?pool[0].id:"")}
function selectedModelForGeneration(){return $("modelSelect").value}
/* put a chat's own model into the picker; if it is gone (deleted) or unknown, fall back to the default one */
function setModelSelect(id){const select=$("modelSelect");const ok=id&&[...select.options].some(o=>o.value===id);select.value=ok?id:defaultModelId()}
function updateModelTrigger(){
  const select=$("modelSelect"),trigger=$("modelTrigger");
  const empty=!modelChoices().length;
  trigger.classList.toggle("is-empty",empty);
  const label=document.createElement("span");label.className="cs-label";
  label.textContent=empty?(lang==="en"?"＋ Add model":"＋ Добавить модель"):(select.selectedOptions[0]?.textContent||tr("Выбрать модель"));
  trigger.replaceChildren(label);
  if(!empty&&select.value){
    const dot=document.createElement("i"),style=document.createElement("span");
    dot.setAttribute("aria-hidden","true");
    style.textContent=document.querySelector('[data-for="settingCreativity"] button[data-value="'+$("settingCreativity").value+'"]')?.textContent||"";
    trigger.append(dot,style);
  }
}
function closeChatOptions(){
  const panel=$("chatOptions");
  if(floating&&panel.contains(floating.anchor))closeFloating();
  panel.hidden=true;$("modelTrigger").setAttribute("aria-expanded","false");
}
function syncModelSelect() {
  const select=$("modelSelect"); const previous=select.value;
  const choices=modelChoices();
  if(!choices.length){select.replaceChildren();closeChatOptions();updateModelTrigger();return}
  select.innerHTML="";
  const placeholder=new Option(lang==="en"?"Choose model":"Выбрать модель","");placeholder.disabled=true;select.append(placeholder);
  choices.forEach(m=>{const o=document.createElement("option");o.value=m.id;o.textContent=m.name;select.append(o)});
  setModelSelect(previous||state.chats.find(c=>c.id===state.chatId)?.model);
}
function renderModels() {
  const grid=$("modelGrid");grid.innerHTML="";
  const customButton=$("customPull");
  if(customButton){
    const customInstalling=state.modelPullId!==null&&state.modelPullSource==="custom";
    customButton.disabled=state.modelPullId!==null;
    customButton.classList.toggle("is-installing",customInstalling);
    customButton.textContent=customInstalling?tr("Устанавливаю…"):tr("Установить");
  }
  if(!state.models.length){
    const info=state.bootstrap?.model_catalog||{};
    grid.innerHTML=`<div class="empty-state">${tr("Модели не найдены.")}<br><br>${safe(info.error||tr("Проверьте наличие models.json рядом с main.py."))}<br><small>${tr("Путь каталога: {path}",{path:safe(info.path||tr("не определён"))})}</small></div>`;
    return;
  }
  state.models.forEach(m=>{
    const card=document.createElement("article");card.className="model-card";card.dataset.modelId=m.id;
    const categories=Array.isArray(m.categories)&&m.categories.length?m.categories:[m.category||"Ollama"];
    const tags=categories.map(tag=>`<span class="model-tag">${safe(tr(tag))}</span>`).join("");
    const installing=state.modelPullId===m.id;
    const pullBusy=state.modelPullId!==null&&!m.installed;
    const canCancel=!!(api()&&api().cancel_model_pull);
    const buttonClass=m.installed||installing?"secondary-button":"primary-button";
    const buttonLabel=m.installed?tr("Удалить"):installing?tr("Устанавливаю…"):tr("Установить");
    card.innerHTML=`<h3>${safe(m.name)} ${tags}</h3><p>${safe(m.description||tr("Локальная языковая модель."))}</p><div class="model-meta">${safe(m.size||"—")} · ${safe(m.memory||"")}${m.vision?" · Vision":""}</div><div class="model-card-actions"><button class="${buttonClass}${installing?" is-installing":""}" data-action="${m.installed?'delete':'pull'}" ${pullBusy?"disabled":""} ${installing?'aria-busy="true"':''}>${buttonLabel}</button><button type="button" class="model-cancel-button" data-action="cancel-pull" aria-label="${safe(tr('Отменить загрузку'))}" ${installing&&canCancel?'':'hidden'}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><span class="progress-label" id="status-${safe(m.id)}">${m.installed?tr('Установлена'):''}</span></div><div class="progress"><i id="progress-${safe(m.id)}"></i></div>`;
    const status=card.querySelector(".progress-label");
    status.textContent=state.modelProgressText[m.id]||(m.installed?tr("Установлена"):"");
    const actionButton=card.querySelector('[data-action="pull"],[data-action="delete"]');
    const cancelButton=card.querySelector('[data-action="cancel-pull"]');
    cancelButton.removeAttribute("title");
    setTip(cancelButton,tr("Отменить загрузку"),{pos:"top"});
    cancelButton.dataset.tipRound="";
    actionButton.disabled=pullBusy;
    cancelButton.onclick=()=>cancelModelPull(m.id);
    actionButton.onclick=async()=>{
      if(m.installed){
        if(!await uiConfirm({title:tr("Удалить модель?"),message:tr("{name} будет удалена с компьютера.",{name:m.name}),confirmText:tr("Удалить"),danger:true}))return;
        try{const r=await api().delete_model(m.installed_id||m.id);if(!r||!r.ok)toast((r&&r.error)||tr("Не удалось выполнить действие: {e}",{e:tr("Удаление модели")}));else{state.models=r.models;syncModelSelect();renderModels();toast(tr("Модель удалена"))}}
        catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
      }else await pullModelFlow(m.id);
    };
    grid.append(card);
  });
}
function isOpenChat(chat){return state.currentView==="chat"&&chat.id===state.chatId}
function renderSidebarChats() {
  const list=$("sidebarChatList");
  if(!list) return;
  const chats=[...state.chats].sort((a,b)=>(b.updated||0)-(a.updated||0));
  list.innerHTML="";
  if(!chats.length){const e=document.createElement("div");e.className="sidebar-empty";e.textContent=tr("Здесь появятся ваши разговоры");list.append(e);return;}
  chats.slice(0,SIDEBAR_CHAT_LIMIT).forEach(chat=>{
    const name=chat.title||tr("Новый чат");
    const row=document.createElement("div");row.className="sidebar-chat-row";
    const item=document.createElement("button");
    item.className="sidebar-chat"+(isOpenChat(chat)?" active":"");
    item.type="button";item.dataset.tip=name;item.dataset.tipAlways="";item.dataset.tipOverflow="";
    const title=document.createElement("span");title.className="sidebar-chat-title";title.textContent=name;
    item.append(title);
    item.onclick=()=>openChat(chat);
    const dots=document.createElement("button");dots.type="button";dots.className="chat-dots";
    dots.dataset.tip=tr("Действия");dots.dataset.tipAlways="";
    dots.setAttribute("aria-label",tr("Действия с чатом «{title}»",{title:name}));dots.setAttribute("aria-haspopup","menu");
    dots.textContent="•••";
    dots.onclick=e=>{e.stopPropagation();openChatMenu(dots,chat)};
    row.append(item,dots);list.append(row);
  });
  if(chats.length>SIDEBAR_CHAT_LIMIT){
    const more=document.createElement("button");more.type="button";more.className="sidebar-more";more.textContent=tr("Открыть всю историю");
    more.onclick=()=>setView("history");list.append(more);
  }
}
function closeNavMenu(){
  const menu=$("navMenu"),toggle=$("navMenuToggle");
  if(menu){if(menu.matches(":popover-open"))menu.hidePopover();menu.hidden=true}
  if(toggle) toggle.setAttribute("aria-expanded","false");
}
function toggleNavMenu(){
  const menu=$("navMenu"),toggle=$("navMenuToggle");
  if(!menu||!toggle)return;
  if(!menu.hidden){closeNavMenu();return}
  menu.hidden=false;menu.showPopover();
  const r=toggle.getBoundingClientRect(),side=$("sidebar"),collapsed=side.classList.contains("collapsed");
  const width=collapsed?200:Math.max(180,side.clientWidth-28);
  menu.style.width=width+"px";
  menu.style.left=Math.max(6,Math.min(innerWidth-width-6,collapsed?r.right+8:side.getBoundingClientRect().left+14))+"px";
  menu.style.top=Math.max(6,Math.min(innerHeight-menu.offsetHeight-6,collapsed?r.bottom-menu.offsetHeight:r.top-menu.offsetHeight-8))+"px";
  toggle.setAttribute("aria-expanded","true");
}

function renderHistory(resetPage=false) {
  if(resetPage)historyVisible=HISTORY_PAGE_SIZE;
  const q=$("historySearch").value.trim().toLocaleLowerCase();const list=$("historyList");list.innerHTML="";
  const chats=state.chats.filter(c=>!q||String(c.title||"").toLocaleLowerCase().includes(q)||(c.messages||[]).some(m=>String(m.content||"").toLocaleLowerCase().includes(q)));
  if(!chats.length){list.innerHTML=`<div class="empty-state">${tr("История пуста или ничего не найдено.")}</div>`;return;}
  chats.slice(0,historyVisible).forEach(chat=>{
    const item=document.createElement("div");item.className="history-item";
    const count=(chat.messages||[]).length;const date=chat.updated?new Date(chat.updated*1000).toLocaleString(lang==="en"?"en-US":"ru-RU"):"";
    item.innerHTML=`<div class="history-icon">◷</div><div class="history-info"><b>${safe(chat.title)}</b><small>${safe(date)} · ${tr("{n} сообщений",{n:count})}</small></div><div class="history-actions"><button data-act="open">${tr("Открыть")}</button><button data-act="rename">${tr("Имя")}</button><button data-act="export">${tr("Экспорт")}</button><button data-act="delete">${tr("Удалить")}</button></div>`;
    item.querySelector('[data-act="open"]').onclick=()=>openChat(chat);
    item.querySelector('[data-act="rename"]').onclick=()=>renameChat(chat);
    item.querySelector('[data-act="export"]').onclick=async()=>{
      try{
        const chatFile=await api().export_chat(chat.id);
        if(!chatFile||!chatFile.ok)throw new Error((chatFile&&chatFile.error)||tr("Не удалось экспортировать чат."));
        if(api().save_export){
          const saved=await api().save_export(chatFile.text,chatFile.filename||"chat");
          if(!saved||!saved.ok)throw new Error((saved&&saved.error)||tr("Не удалось сохранить экспорт."));
          if(!saved.cancelled)toast(tr("Экспорт сохранён"));
        }else{
          downloadText(chatFile.text,(chatFile.filename||"chat")+".md");
        }
      }catch(error){toast(tr("Ошибка: {e}",{e:error.message||String(error)}))}
    };
    item.querySelector('[data-act="delete"]').onclick=()=>deleteChat(chat);
    list.append(item);
  });
  if(chats.length>historyVisible){
    const more=document.createElement("button");more.type="button";more.className="history-more secondary-button";
    more.textContent=`${tr("Показать ещё")} (${chats.length-historyVisible})`;
    more.onclick=()=>{historyVisible+=HISTORY_PAGE_SIZE;renderHistory()};list.append(more);
  }
}
function downloadText(text,name){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([text],{type:"text/markdown;charset=utf-8"}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
async function openChat(chat){
  if(state.sendPending)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  flushComposerSwap();
  cancelMessageEdit();
  saveDraft();
  stashAttachments();
  let fullChat=chat;
  try{
    if(api()&&api().get_chat){
      const res=await api().get_chat(chat.id);
      if(res&&res.ok&&res.chat)fullChat=res.chat;
    }
  }catch(_){}
  state.chatId=fullChat.id;state.attachments=state.attachmentDrafts.get(fullChat.id)||[];state.attachmentDrafts.delete(fullChat.id);
  state.history=JSON.parse(JSON.stringify(fullChat.messages||[]));setModelSelect(fullChat.model);applyChatOptions();renderWelcome();
  deferComposerSwap(()=>{renderAttachments();restoreDraft(fullChat.id)});
  restoreLiveBubble();setSendState(viewingGeneration());
  renderSidebarChats();setView("chat");
}
function newChat(){
  if(state.sendPending)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  flushComposerSwap();
  cancelMessageEdit();
  saveDraft();
  stashAttachments();
  resetToNewChat();
  renderSidebarChats();setView("chat");
}
function resetToNewChat(){
  state.chatId=null;state.attachments=state.attachmentDrafts.get("new")||[];state.attachmentDrafts.delete("new");
  state.history=[];setModelSelect("");applyChatOptions();renderWelcome();
  deferComposerSwap(()=>{renderAttachments();restoreDraft(null)});
  restoreLiveBubble();setSendState(viewingGeneration());
}
/* ---------- shared helper: range slider with a filled track (the fill width is the --fill custom property) ---------- */
function paintRange(input){
  const min=Number(input.min||0),max=Number(input.max||100),v=Number(input.value);
  const ratio=max>min?Math.min(1,Math.max(0,(v-min)/(max-min))):0;
  /* the 14px thumb never reaches the track ends, so the fill is measured between thumb centres */
  input.style.setProperty("--fill","calc(7px + (100% - 14px) * "+ratio+")");
}
document.querySelectorAll('input[type="range"]').forEach(r=>{paintRange(r);r.addEventListener("input",()=>paintRange(r))});
/* ---------- shared helper: custom +/- arrows for number fields (the native spin buttons are hidden in CSS) ---------- */
function enhanceNumberInput(input){
  if(input.closest(".num-field"))return;
  const wrap=document.createElement("span");wrap.className="num-field";input.before(wrap);wrap.append(input);
  const steps=document.createElement("span");steps.className="num-steps";
  const mk=dir=>{
    const b=document.createElement("button");b.type="button";b.className="num-step "+dir;b.tabIndex=-1;b.setAttribute("aria-hidden","true");
    b.innerHTML='<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5l4-4 4 4"/></svg>';return b;
  };
  const up=mk("up"),down=mk("down");steps.append(up,down);wrap.append(steps);
  const sync=()=>{
    const v=parseFloat(input.value),min=input.min!==""?parseFloat(input.min):-Infinity,max=input.max!==""?parseFloat(input.max):Infinity;
    up.disabled=input.disabled||(!isNaN(v)&&v>=max);down.disabled=input.disabled||(!isNaN(v)&&v<=min);
  };
  const bump=dir=>{
    try{dir==="up"?input.stepUp():input.stepDown()}catch(e){return}
    input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));sync();
  };
  [[up,"up"],[down,"down"]].forEach(([b,dir])=>{
    let t1=0,t2=0;const stop=()=>{clearTimeout(t1);clearInterval(t2)};
    b.addEventListener("pointerdown",e=>{if(e.button!==0)return;e.preventDefault();bump(dir);t1=setTimeout(()=>{t2=setInterval(()=>bump(dir),70)},380)});   // hold to repeat
    ["pointerup","pointerleave","pointercancel"].forEach(ev=>b.addEventListener(ev,stop));
  });
  input.addEventListener("input",sync);input.addEventListener("change",sync);sync();
}

/* ---------- shared helper: button with a spinning icon while an async task runs ---------- */
/* markup: <button class="btn-spin"><svg class="spin-ico">…</svg><span class="spin-clip"><span class="spin-label">Text</span></span></button>
   the label slides away, the icon takes its place and turns; when the task is done the current turn is finished and everything slides back */
async function runWithSpinner(btn,task){
  if(!btn||btn.getAttribute("aria-busy")==="true")return;
  const ico=btn.querySelector(".spin-ico"),still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  btn.style.minWidth=btn.offsetWidth+"px";          // the button keeps its width, so its neighbours do not move
  btn.setAttribute("aria-busy","true");btn.classList.add("is-loading");
  try{return await task()}
  finally{
    await new Promise(res=>{
      if(!ico||still)return res();
      const done=()=>{ico.removeEventListener("animationiteration",done);res()};
      ico.addEventListener("animationiteration",done);setTimeout(done,2000);
    });
    btn.classList.remove("is-loading");btn.removeAttribute("aria-busy");
    setTimeout(()=>{btn.style.minWidth=""},340);
  }
}
/* ---------- shared helpers: file sizes, tooltip data ---------- */
function formatBytes(n){
  const u=lang==="en"?["B","KB","MB","GB"]:["Б","КБ","МБ","ГБ"];
  let i=0,v=Math.max(0,Number(n)||0);
  while(v>=1024&&i<u.length-1){v/=1024;i++}
  let s=(i===0||v>=10)?String(Math.round(v)):v.toFixed(1).replace(/\.0$/,"");
  if(lang!=="en")s=s.replace(".",",");
  return s+" "+u[i];
}
/* size of an attachment in bytes: images/files are kept as base64 (3 bytes per 4 characters), restored text files as plain text */
function attachmentBytes(a){
  if(a.data){const d=String(a.data);return Math.floor(d.length*3/4)-(d.endsWith("==")?2:d.endsWith("=")?1:0)}
  if(a.text!==undefined)return new Blob([a.text]).size;
  return 0;
}
/* turn any element into a custom-tooltip target: opts.sub = second line, opts.pos = top | bottom | right */
function setTip(el,text,opts={}){
  el.dataset.tip=text;el.dataset.tipAlways="";
  if(opts.pos)el.dataset.tipPos=opts.pos;
  if(opts.sub)el.dataset.tipSub=opts.sub;else delete el.dataset.tipSub;
}
function renderAttachments(){
  const box=$("attachments");box.innerHTML="";
  state.attachments.forEach((a,i)=>{
    const chip=document.createElement("div");chip.className="attachment-chip "+(a.preview?"is-image":"is-file");setTip(chip,a.name,{sub:formatBytes(attachmentBytes(a)),pos:"top"});
    if(a.preview){
      const open=document.createElement("button");open.type="button";open.className="attachment-open";
      open.setAttribute("aria-label",tr("Открыть изображение")+": "+a.name);
      const img=document.createElement("img");img.src=a.preview;img.alt=a.name;img.draggable=false;open.append(img);
      open.onclick=()=>openImageViewer(a.preview,a.name);chip.append(open);
    }
    else{const ico=document.createElement("span");ico.className="attachment-ico";ico.innerHTML=ICON_FILE;const nm=document.createElement("span");nm.className="attachment-name";nm.textContent=a.name;chip.append(ico,nm)}
    const rm=document.createElement("button");rm.type="button";rm.className="attachment-remove";rm.setAttribute("aria-label",tr("Убрать {name}",{name:a.name}));rm.innerHTML=ICON_X;
    rm.onclick=()=>{if(a.preview)URL.revokeObjectURL(a.preview);state.attachments.splice(i,1);renderAttachments()};
    chip.append(rm);box.append(chip);
  });
}
function readFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader(),isImage=file.type.startsWith("image/")||/\.(png|jpe?g|gif|webp|bmp|avif)$/i.test(file.name);reader.onload=()=>resolve({name:file.name,kind:isImage?"image":"text",data:String(reader.result).split(",")[1],preview:isImage?URL.createObjectURL(file):null});reader.onerror=reject;reader.readAsDataURL(file)})}
function openAttachmentMenu(anchor){
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  if(floating&&floating.anchor===anchor){closeFloating();anchor.setAttribute("aria-expanded","false");return}
  const menu=document.createElement("div");menu.className="float-menu attachment-menu";menu.setAttribute("role","menu");
  const head=document.createElement("div");head.className="attachment-menu-head";
  const title=document.createElement("b");title.textContent=tr("Прикрепить файл");
  const subtitle=document.createElement("span");subtitle.textContent=tr("Выберите тип файла");head.append(title,subtitle);menu.append(head);
  const types=[
    {title:"Изображения",detail:"Фотографии и другие картинки",accept:"image/*",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/></svg>'},
    {title:"PDF-документ",detail:"Документы PDF",accept:".pdf,application/pdf",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 16h2a1.5 1.5 0 0 0 0-3H8v5m6-5v5m0-5h1a2.5 2.5 0 0 1 0 5h-1"/></svg>'},
    {title:"Документ Word",detail:"Файлы DOCX",accept:".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13l1.2 5 1.8-4 1.8 4 1.2-5"/></svg>'},
    {title:"Текст и код",detail:"TXT, CSV, JSON и исходный код",accept:".txt,.md,.csv,.log,.json,.xml,.yaml,.yml,.toml,.ini,.sql,.html,.css,.js,.ts,.py,.sh,.bat",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-10-2 12"/></svg>'},
    {title:"Все файлы",detail:"Любой формат файла",accept:"*/*",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/></svg>'}
  ];
  types.forEach(type=>{
    const item=document.createElement("button");item.type="button";item.className="attachment-type";item.setAttribute("role","menuitem");
    const icon=document.createElement("span");icon.className="attachment-type-icon";icon.innerHTML=type.icon;
    const copy=document.createElement("span");copy.className="attachment-type-copy";
    const label=document.createElement("b");label.textContent=tr(type.title);
    const detail=document.createElement("small");detail.textContent=tr(type.detail);copy.append(label,detail);item.append(icon,copy);
    item.onclick=()=>{closeFloating();$("fileInput").accept=type.accept;$("fileInput").click();anchor.focus({preventScroll:true})};
    menu.append(item);
  });
  menuKeys(menu);
  openFloating(anchor,menu,{side:"above",rect:anchor.closest(".composer").getBoundingClientRect(),onClose:()=>anchor.setAttribute("aria-expanded","false")});
  anchor.setAttribute("aria-expanded","true");
  const first=menu.querySelector(".attachment-type");if(first)first.focus({preventScroll:true});
}
async function send() {
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  if(state.generating){
    if(!viewingGeneration()){toast(tr("Идёт генерация в другом чате. Дождитесь её завершения."));return}
    if(state.taskId)await api().stop_generation(state.taskId);
    return;
  }
  /* closed synchronously, before the first await: a double click / repeated Enter cannot start a second request */
  if(state.sendPending)return;
  const promptValue=$("promptInput").value,draftOwner=state.chatId,editing=state.editingMessage;
  const text=promptValue.trim();if(!text&&!state.attachments.length)return;
  if(editing&&(editing.chatId!==state.chatId||editing.index<0||editing.index>=state.history.length)){cancelMessageEdit();toast(tr("Не удалось применить изменение. Исходный чат восстановлен."));return}
  const model=selectedModelForGeneration();if(!model){toast(tr("Сначала установите или выберите модель."));setView("models");return}
  const historyForSend=editing?state.history.slice(0,editing.index):state.history;
  state.sendPending=true;state.earlyEvents=[];
  const attach=state.attachments;state.attachmentDrafts.delete(draftOwner||"new");state.attachments=[];state.pendingAttachments=attach;renderAttachments();
  let r=null,failure="";
  try{
    r=await api().send_message({model,content:text,attachments:attach.map(({name,kind,data,text})=>({name,kind,data,text})),history:historyForSend,replace_branch:!!editing,chat_id:state.chatId});
  }catch(e){failure=(e&&e.message)||String(e)}
  if(!r||!r.ok){
    /* both a negative answer and an exception bring the files back (together with anything attached meanwhile) */
    state.sendPending=false;state.pendingAttachments=[];state.earlyEvents=[];
    state.attachments=attach.concat(state.attachments);renderAttachments();
    toast((r&&r.error)||failure||tr("Не удалось отправить сообщение."));
    return;
  }
  state.pendingAttachments=[];attach.forEach(a=>{if(a.preview&&a.preview.startsWith("blob:"))URL.revokeObjectURL(a.preview)});
  if(editing){
    state.history=historyForSend;state.editingMessage=null;$("editModeBar").hidden=true;
    state.attachments=editing.previousAttachments||[];$("promptInput").value=editing.previousText||"";
    autoGrow();renderAttachments();renderWelcome();
  }
  state.taskId=r.task_id;state.chatId=r.chat_id||state.chatId;state.genChatId=state.chatId;state.generating=true;state.liveRaw="";
  state.lastUserText=text;
  if(!editing)try{localStorage.removeItem(draftKey(draftOwner))}catch(e){}
  if(!editing&&$("promptInput").value===promptValue){$("promptInput").value="";saveDraft()}else saveDraft();
  autoGrow();renderSidebarChats();
  state.history.push(r.user_message);appendMessage("user",r.user_message.content,r.user_message,state.history.length-1);
  const assistant=appendMessage("assistant",tr("Думаю…"),{},state.history.length,true);assistant.body.innerHTML=`<span class="typing">${tr("Думаю…")}</span>`;
  state.liveBody=assistant.body;state.liveWrap=assistant.wrap;setSendState(true);
  state.sendPending=false;flushEarlyEvents();
}
const REGEN_MENU=[
  {id:"other",label:"Другой вариант",hint:"Дай другой вариант ответа на мой последний запрос: сделай иначе, чем в предыдущем ответе."},
  {id:"short",label:"Короче",hint:"Перепиши ответ короче: оставь только самое главное."},
  {id:"detailed",label:"Подробнее",hint:"Перепиши ответ подробнее: добавь детали, примеры и пояснения."},
  {id:"simple",label:"Проще",hint:"Перепиши ответ проще: понятным языком, без сложных терминов."},
  {id:"precise",label:"Точнее",hint:"Перепиши ответ точнее и серьёзнее: только проверенные факты, без выдумок. Если в чём-то не уверен, так и скажи."},
  {id:"creative",label:"Креативнее",hint:"Перепиши ответ креативнее: смелее, оригинальнее, с нестандартными идеями."}
];
function openRegenMenu(anchor,index){
  if(floating&&floating.anchor===anchor){closeFloating();return}
  if(state.generating){toast(tr("Идёт генерация. Дождитесь её завершения."));return}
  const menu=document.createElement("div");menu.className="float-menu regen-menu";menu.setAttribute("role","menu");
  const head=document.createElement("div");head.className="popup-head";head.innerHTML="<span>"+tr("Как повторить?")+"</span>";
  menu.append(head);
  REGEN_MENU.forEach(opt=>{
    const b=document.createElement("button");b.type="button";b.className="float-item";b.setAttribute("role","menuitem");
    b.textContent=tr(opt.label);
    b.onclick=()=>{closeFloating();regenerate(index,opt.hint)};
    menu.append(b);
  });
  menuKeys(menu);
  openFloating(anchor,menu,{side:"top"});
}
async function regenerate(index, styleHint) {
  if(state.sendPending)return;
  if(state.generating){toast(tr("Идёт генерация. Дождитесь её завершения."));return}
  const assistant=state.history[index];if(!assistant||assistant.role!=="assistant")return;
  /* nothing is removed from the screen until the backend has accepted the request, so a failure needs no restore */
  const history=state.history.slice(0,index);
  const lastUser=[...history].reverse().find(m=>m.role==="user");if(!lastUser)return;
  const hint=styleHint||REGEN_MENU[0].hint;
  const modelHistory=[...history,{role:"assistant",content:assistant.content||""}];
  state.sendPending=true;state.earlyEvents=[];
  let r=null,failure="";
  try{
    r=await api().send_message({model:selectedModelForGeneration(),content:hint,attachments:[],history:modelHistory,chat_id:state.chatId});
  }catch(e){failure=(e&&e.message)||String(e)}
  if(!r||!r.ok){
    state.sendPending=false;state.earlyEvents=[];
    toast((r&&r.error)||failure||tr("Не удалось повторить ответ. Прежний ответ сохранён."));
    return;
  }
  state.history=history;renderWelcome();
  state.taskId=r.task_id;state.chatId=r.chat_id||state.chatId;state.genChatId=state.chatId;state.generating=true;state.liveRaw="";
  const m=appendMessage("assistant",tr("Думаю…"),{},history.length,true);m.body.innerHTML=`<span class="typing">${tr("Думаю…")}</span>`;
  state.liveBody=m.body;state.liveWrap=m.wrap;setSendState(true);
  state.sendPending=false;flushEarlyEvents();
}
/* events can arrive before send_message() has returned the task id: keep them and replay afterwards */
function flushEarlyEvents(){const queue=state.earlyEvents||[];state.earlyEvents=[];queue.forEach(([t,d])=>handleChatEvent(t,d))}
let streamFrame=0;
function handleChatEvent(type,detail) {
  if(!detail)return;
  if(state.sendPending){state.earlyEvents.push([type,detail]);return}
  if(detail.task_id!==state.taskId)return;
  /* the screen is touched only while the generating chat is the one on screen; the data itself is kept in state */
  const live=viewingGeneration()&&state.liveBody&&state.liveBody.isConnected;
  if(type==="chat_chunk"){
    state.liveRaw=(state.liveRaw||"")+detail.text;
    if(live&&!streamFrame)streamFrame=requestAnimationFrame(()=>{
      streamFrame=0;if(state.taskId!==detail.task_id||!viewingGeneration()||!state.liveBody?.isConnected)return;
      const scroll=$("chatScroll"),follow=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<48;
      state.liveBody.dataset.raw=state.liveRaw;state.liveBody.innerHTML=markdown(state.liveRaw);
      if(follow)scroll.scrollTop=scroll.scrollHeight;
    });
  }
  if(type==="chat_stage"&&live&&!state.liveRaw){state.liveBody.innerHTML=`<span class="typing">${safe(trb(detail.stage))}…</span>`}
  if(type==="chat_done"||type==="chat_error"){cancelAnimationFrame(streamFrame);streamFrame=0}
  if(type==="chat_done"){
    const viewing=viewingGeneration();
    const answer=detail.answer||state.liveRaw||"";
    const body=live?state.liveBody:null;
    state.taskId=null;state.generating=false;state.genChatId=null;state.liveRaw="";state.liveBody=null;state.liveWrap=null;
    if(detail.chat_deleted){
      /* the chat was deleted while the model was answering: nothing was saved */
      if(viewing){state.chatId=null;state.history=[];renderWelcome()}
    }else{
      if(detail.chat_id&&viewing)state.chatId=detail.chat_id;
      if(viewing){
        if(body){body.dataset.raw=answer;body.innerHTML=markdown(answer)}
        if(detail.stopped&&!answer){body?.closest(".message")?.remove()}else state.history.push({role:"assistant",content:answer});state.lastAnswer=answer;
        if(detail.speed)$("contextInfo").textContent=tr("{n} ток/с",{n:detail.speed.toFixed(1)});
        if(detail.context_tokens)$("contextInfo").textContent+=tr(" · контекст ~{n} токенов",{n:detail.context_tokens.toLocaleString(lang==="en"?"en-US":"ru-RU")});
      }
      if(detail.save_error)toast(tr("Ответ получен, но не сохранён: {e}",{e:detail.save_error}));
    }
    setSendState(false);if(viewing)$("chatScroll").scrollTop=$("chatScroll").scrollHeight;renderSidebarChats();
  }
  if(type==="chat_error"){
    const body=live?state.liveBody:null;
    state.taskId=null;state.generating=false;state.genChatId=null;state.liveRaw="";state.liveBody=null;state.liveWrap=null;
    const saved=state.chats.find(c=>c.id===detail.chat_id);
    if(saved&&state.chatId===saved.id){state.history=structuredClone(saved.messages);renderWelcome()}
    else if(body)body.innerHTML=`<p class="error-text">${safe(tr("Ошибка: {e}",{e:trb(detail.error)}))}</p>`;
    setSendState(false);toast(detail.error);
  }
}
function autoGrow(){const t=$("promptInput");t.style.height="auto";t.style.height=Math.min(t.scrollHeight,160)+"px"}
async function refreshMetrics(){
  if(!monitoringOn())return;
  try{
    const metrics=await api().get_metrics();
    for(const [key,label,bar] of METRIC_CARDS){
      const value=metrics[key]||"—";
      $(label).textContent=value;
      $(bar).style.width=Math.min(100,Math.max(0,parseFloat(value)||0))+"%";
    }
  }catch(e){/* Monitoring is best-effort. */}
}
function applyTheme(theme){
  document.body.classList.toggle("light",theme==="light");
  $("settingTheme").value=theme;syncSegmented();
  /* keep the persisted setting in step with the appearance editor's base theme */
  if(state.bootstrap&&state.settings.theme!==theme)setSetting("theme",theme);
}
const settingWrites=new Map(),confirmedSettings=new Map();
async function setSetting(key,value){
  if(!settingWrites.has(key))confirmedSettings.set(key,state.settings[key]);
  state.settings[key]=value;
  const write=Promise.resolve(settingWrites.get(key)).catch(()=>{}).then(async()=>{
    const r=await api().update_setting(key,value);if(!r?.ok)throw Error(r?.error||"storage error");
    confirmedSettings.set(key,value);
  });
  settingWrites.set(key,write);
  try{await write;return true}catch(e){
    if(settingWrites.get(key)===write){
      state.settings[key]=confirmedSettings.get(key);setupSettings(false);
      if(key==="language")setLanguage(state.settings.language);
      if(key.startsWith("sidebar_")){initSidebar();applySidebarLabels(true)}
      if(key==="metrics"||key==="monitoring")applyMonitoring(true);
    }
    toast(tr("Не удалось сохранить настройку: {e}",{e:e.message||String(e)}));return false;
  }finally{if(settingWrites.get(key)===write){settingWrites.delete(key);confirmedSettings.delete(key)}}
}
function setupSettings(normalize=true){
  const s=state.settings;appearance.restore(state.bootstrap.appearance,s.theme||"dark");
  $("settingKeep").value=s.keep_alive||"5 минут (по умолчанию)";
  $("settingLanguage").value=s.language||"ru";
  if(normalize)applyChatOptions();
  $("settingVoiceQuality").value=s.voice_quality||"Точнее (small, около 470 МБ)";
  const voiceLang=["Русский","English"].includes(s.voice_lang)?s.voice_lang:"Русский";
  $("settingVoiceLang").value=voiceLang;
  if(normalize&&s.voice_lang!==voiceLang)setSetting("voice_lang",voiceLang);
  $("settingAutoUpdates").checked=s.suppress_update_prompts!==true;
  $("settingTtsVoice").innerHTML="";(state.bootstrap.tts.voices||[]).forEach(v=>{const o=document.createElement("option");o.value=v;o.textContent=v;$("settingTtsVoice").append(o)});
  $("settingTtsVoice").value=s.tts_voice||state.bootstrap.tts.voice;
  $("settingTtsVolume").value=String(ttsVolumePercent());paintRange($("settingTtsVolume"));
  $("ttsVolumeValue").value=ttsVolumePercent()+"%";
  document.querySelectorAll("[data-metric]").forEach(c=>c.checked=(s.metrics||["cpu_load","gpu_load","ram"]).includes(c.dataset.metric));
  if($("settingNumPredict"))$("settingNumPredict").value=String(s.num_predict||"4096");
  if($("settingShowThinking"))$("settingShowThinking").checked=s.show_thinking===true;
  if($("settingSystemPrompt"))$("settingSystemPrompt").value=s.system_prompt||"";
  $("appVersion").textContent=state.bootstrap.app.version;
  updateVoiceReadyText();
}
const playingSpeech=new Set();
let ttsVolume=100;
try{const stored=Number(localStorage.getItem("kernelai.ttsVolume"));if(Number.isFinite(stored))ttsVolume=Math.min(100,Math.max(0,stored))}catch(e){}
function ttsVolumePercent(){return ttsVolume}
function setTtsVolume(value){
  ttsVolume=Math.min(100,Math.max(0,Math.round(Number(value)||0)));
  try{localStorage.setItem("kernelai.ttsVolume",String(ttsVolume))}catch(e){}
  for(const audio of playingSpeech)audio.volume=ttsVolume/100;
}
let currentAudio=null;
let speakBtnActive=null;
let speakTaskId=null;
let ttsQueue=[];
let ttsTotalChunks=1;
let ttsPlayedChunks=0;
function setSpeakBtnLabel(btn,stopping){
  if(!btn)return;
  btn.classList.toggle("is-speaking",!!stopping);
  const label=stopping?tr("Остановить"):tr("Озвучить");
  btn.dataset.tip=label;btn.setAttribute("aria-label",label);
  if(!btn.querySelector(".ico"))btn.textContent=label;
}
function resetAllSpeakButtons(){
  document.querySelectorAll(".message-actions button.is-speaking").forEach(b=>setSpeakBtnLabel(b,false));
  speakBtnActive=null;
}
async function stopSpeak(){
  ttsQueue=[];ttsTotalChunks=1;ttsPlayedChunks=0;
  try{if(currentAudio){currentAudio.pause();currentAudio.src="";playingSpeech.delete(currentAudio);currentAudio=null}}catch(e){}
  try{if(api()&&api().stop_speak)await api().stop_speak()}catch(e){}
  speakTaskId=null;resetAllSpeakButtons();
}
function playNextSpeakChunk(){
  if(currentAudio||!ttsQueue.length)return;
  const b64=ttsQueue.shift();
  try{
    currentAudio=new Audio("data:audio/wav;base64,"+b64);
    currentAudio.volume=ttsVolumePercent()/100;
    playingSpeech.add(currentAudio);
    currentAudio.onended=()=>{
      playingSpeech.delete(currentAudio);
      currentAudio=null;
      ttsPlayedChunks++;
      if(ttsQueue.length){playNextSpeakChunk()}
      else if(ttsPlayedChunks>=ttsTotalChunks){speakTaskId=null;resetAllSpeakButtons()}
    };
    currentAudio.onerror=()=>{playingSpeech.delete(currentAudio);ttsQueue=[];currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))};
    currentAudio.play().catch(()=>{playingSpeech.delete(currentAudio);ttsQueue=[];currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))});
  }catch(e){ttsQueue=[];currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))}
}
function playSpeakAudio(b64){
  ttsQueue.push(b64);
  playNextSpeakChunk();
}
async function speakText(text, btn){
  if(btn && speakBtnActive===btn && (currentAudio||speakTaskId)){await stopSpeak();return}
  text=String(text||"").trim();
  /* Ignore placeholder while the model is still generating */
  if(!text || text==="Думаю…" || text==="Thinking…" || text==="Думаю" || text==="Thinking"){
    toast(tr("Сначала дождитесь полного ответа"));
    return;
  }
  await stopSpeak();
  state.lastSpeakText=text;
  if(btn){speakBtnActive=btn;setSpeakBtnLabel(btn,true)}
  let r;
  try{r=await api().speak(text)}catch(e){resetAllSpeakButtons();toast(String(e&&e.message||e));return}
  if(!r||!r.ok){
    resetAllSpeakButtons();
    if(r&&r.need_install){await installVoiceFlow(r.voice,text);return}
    toast((r&&r.error)||tr("Не удалось озвучить"));
    return;
  }
  if(r.started){speakTaskId=r.task_id||null;return}
  if(!r.audio){resetAllSpeakButtons();toast(tr("Пустой ответ озвучивания"));return}
  playSpeakAudio(r.audio);
}
window.addEventListener("tts_stopped",()=>{ttsQueue=[];try{if(currentAudio){currentAudio.pause();currentAudio.src="";playingSpeech.delete(currentAudio);currentAudio=null}}catch(e){}speakTaskId=null;resetAllSpeakButtons()});
window.addEventListener("tts_audio",e=>{
  const d=e.detail||{};
  if(speakTaskId && d.task_id && d.task_id!==speakTaskId)return;
  if(typeof d.total_chunks==="number")ttsTotalChunks=d.total_chunks;
  if(d.audio)playSpeakAudio(d.audio);
});
let pendingVcSpeak=null;
window.addEventListener("tts_error",async e=>{
  const d=e.detail||{};
  if(speakTaskId && d.task_id && d.task_id!==speakTaskId)return;
  speakTaskId=null;resetAllSpeakButtons();
  if(d.need_vc_redist){
    pendingVcSpeak=state.lastSpeakText||null;
    const ok=await uiConfirm({
      title:tr("Не хватает компонентов Visual C++"),
      message:tr("Для озвучивания нужны компоненты Microsoft Visual C++. Установить их сейчас? Это разовая установка и может занять несколько минут."),
      confirmText:tr("Установить"),
      cancelText:tr("Не сейчас")
    });
    if(!ok){pendingVcSpeak=null;return}
    try{
      const r=await api().install_vc_redist();
      if(!r||!r.ok)throw new Error((r&&r.error)||tr("Не удалось запустить установку."));
      taskSet("vc-redist",{title:()=>tr("Устанавливаю Visual C++…"),doneTitle:()=>tr("Visual C++ установлен"),progress:null,state:"run"});
    }catch(err){
      pendingVcSpeak=null;
      toast(tr("Не удалось установить Visual C++: {e}",{e:err.message||String(err)}));
    }
    return;
  }
  toast((d&&d.error)||tr("Не удалось озвучить"));
});
window.addEventListener("vc_redist_status",e=>{
  const d=e.detail||{};
  taskSet("vc-redist",{title:()=>trb(d.text)||tr("Устанавливаю Visual C++…"),doneTitle:()=>tr("Visual C++ установлен"),progress:null,state:"run"});
});
window.addEventListener("vc_redist_progress",e=>{
  const d=e.detail||{};const p=typeof d.progress==="number"?d.progress:null;
  const transfer=p!=null?transferDetails("vc-redist",{progress:p,downloaded:d.downloaded,total:d.total}):"";
  taskSet("vc-redist",{title:()=>tr("Скачиваю Visual C++…"),doneTitle:()=>tr("Visual C++ установлен"),progress:p,transfer,state:"run"});
});
window.addEventListener("vc_redist_done",e=>{
  const d=e.detail||{};
  if(d.ok){
    taskEnd("vc-redist",true);
    const text=pendingVcSpeak;pendingVcSpeak=null;
    if(text)speakText(text);
  }else{
    taskEnd("vc-redist",false,trb(d.error));
    pendingVcSpeak=null;
    toast(tr("Не удалось установить Visual C++: {e}",{e:trb(d.error)||""}));
  }
});
const WHISPER_RATE=16000;
const MAX_VOICE_SECONDS=120;
/* safely frees everything a recording may hold; can be called at any stage, any number of times */
async function releaseMic(){
  const processor=state.processor,source=state.voiceSource,stream=state.voiceStream,ctx=state.audioContext;
  state.processor=null;state.voiceSource=null;state.voiceStream=null;state.audioContext=null;
  if(processor){processor.onaudioprocess=null;try{processor.disconnect()}catch(e){}}
  if(source){try{source.disconnect()}catch(e){}}
  if(stream){try{stream.getTracks().forEach(t=>{try{t.stop()}catch(e){}})}catch(e){}}
  if(ctx&&ctx.state!=="closed"){try{await ctx.close()}catch(e){}}
  $("micButton").classList.remove("recording");
}
async function startMic(){
  if(state.micStarting||state.micStopping||state.transcribing)return;
  if(state.voiceStream){stopMic();return}
  if(!state.bootstrap.voice.ready){await installWhisperFlow();return}
  if(!state.settings.mic_consent){
    const ok=await uiConfirm({title:tr("Разрешить доступ к микрофону?"),message:tr("Kernel AI использует микрофон только пока вы записываете голос. Запись обрабатывается на вашем компьютере и никуда не отправляется."),confirmText:tr("Разрешить"),cancelText:tr("Не разрешать")});
    if(!ok)return;
    /* awaited: the Python side checks this flag when WebView2 asks for the microphone */
    if(!await setSetting("mic_consent",true))return;
  }
  state.voiceOwner=state.chatId;state.micStarting=true;
  try{
    state.voiceStream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}});
    const AC=window.AudioContext||window.webkitAudioContext;
    try{state.audioContext=new AC({sampleRate:WHISPER_RATE})}catch(e){state.audioContext=new AC()}
    const ctx=state.audioContext;
    if(ctx.state==="suspended")await ctx.resume();
    /* the real rate of the audio device can differ from the requested one; it is resampled before the WAV is written */
    state.voiceRate=ctx.sampleRate||WHISPER_RATE;state.voiceChunks=[];state.voiceSamples=0;state.voiceLimitHit=false;
    const source=ctx.createMediaStreamSource(state.voiceStream);state.voiceSource=source;
    const processor=ctx.createScriptProcessor(4096,1,1);
    const limit=state.voiceRate*MAX_VOICE_SECONDS;
    processor.onaudioprocess=e=>{
      if(state.processor!==processor||state.voiceSamples>=limit)return;
      const data=e.inputBuffer.getChannelData(0);
      state.voiceChunks.push(new Float32Array(data));state.voiceSamples+=data.length;
      if(state.voiceSamples>=limit&&!state.voiceLimitHit){
        state.voiceLimitHit=true;
        setTimeout(()=>{toast(tr("Достигнут предел записи — {n} с. Распознаю записанное.",{n:MAX_VOICE_SECONDS}));stopMic()},0);
      }
    };
    state.processor=processor;
    source.connect(processor);processor.connect(ctx.destination);
    $("micButton").classList.add("recording");$("voiceNote").textContent=tr("Идёт запись… нажмите микрофон, чтобы закончить.");
  }catch(e){
    /* the stream may already be open: switch the microphone off whatever failed */
    await releaseMic();state.voiceChunks=[];state.voiceSamples=0;
    if(e&&(e.name==="NotAllowedError"||e.name==="SecurityError"||e.name==="PermissionDeniedError")){
      setSetting("mic_consent",false);
      await openModal({title:tr("Нет доступа к микрофону"),message:tr("Система запретила доступ к микрофону. Откройте Параметры Windows → Конфиденциальность → Микрофон, разрешите доступ приложениям и попробуйте снова."),confirmText:tr("Понятно"),hideCancel:true});
    }else toast(tr("Не удалось включить микрофон: {e}",{e:(e&&e.message)||String(e)}));
  }finally{state.micStarting=false}
}
async function stopMic(){
  if(!state.voiceStream||state.micStopping)return;
  state.micStopping=true;
  const owner=state.voiceOwner===undefined?state.chatId:state.voiceOwner;
  const chunks=state.voiceChunks,rate=state.voiceRate||WHISPER_RATE;
  state.voiceChunks=[];state.voiceSamples=0;state.voiceLimitHit=false;
  try{
    await releaseMic();
    const length=chunks.reduce((a,c)=>a+c.length,0);
    if(!length){toast(tr("Запись пустая."));return}
    state.transcribing=true;$("voiceNote").textContent=tr("Распознаю речь локально…");
    let samples=new Float32Array(length);let off=0;chunks.forEach(c=>{samples.set(c,off);off+=c.length});
    samples=resampleAudio(samples,rate,WHISPER_RATE);
    const r=await api().transcribe_audio(arrayBufferToBase64(encodeWav(samples,WHISPER_RATE)));
    if(r&&r.ok&&owner!==state.chatId){
      if(!owner||state.chats.some(c=>c.id===owner)){const key=draftKey(owner);localStorage.setItem(key,[(localStorage.getItem(key)||"").trim(),r.text].filter(Boolean).join(" "))}
    }else if(r&&r.ok){$("promptInput").value=[$("promptInput").value.trim(),r.text].filter(Boolean).join(" ");autoGrow();saveDraft();$("promptInput").focus()}
    else toast((r&&r.error)||tr("Не удалось распознать речь."));
  }catch(e){
    toast(tr("Не удалось распознать речь: {e}",{e:(e&&e.message)||String(e)}));
  }finally{
    await releaseMic();
    state.transcribing=false;state.micStopping=false;$("voiceNote").textContent="";
  }
}
/* converts audio to the target sample rate (averaging when lowering, linear interpolation when raising) */
function resampleAudio(samples,from,to){
  if(!samples.length||!from||from===to)return samples;
  const ratio=from/to,outLength=Math.max(1,Math.floor(samples.length/ratio)),out=new Float32Array(outLength);
  if(ratio>1){
    for(let i=0;i<outLength;i++){
      const start=Math.floor(i*ratio),end=Math.min(samples.length,Math.max(start+1,Math.floor((i+1)*ratio)));
      let sum=0;for(let j=start;j<end;j++)sum+=samples[j];out[i]=sum/(end-start);
    }
  }else{
    for(let i=0;i<outLength;i++){
      const pos=i*ratio,i0=Math.floor(pos),i1=Math.min(i0+1,samples.length-1),frac=pos-i0;
      out[i]=samples[i0]+(samples[i1]-samples[i0])*frac;
    }
  }
  return out;
}
function arrayBufferToBase64(buffer){
  const bytes=new Uint8Array(buffer);let binary="";const step=0x8000;
  for(let i=0;i<bytes.length;i+=step)binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+step));
  return btoa(binary);
}
function encodeWav(samples,rate){const buffer=new ArrayBuffer(44+samples.length*2),view=new DataView(buffer);const write=(o,s)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i))};write(0,"RIFF");view.setUint32(4,36+samples.length*2,true);write(8,"WAVE");write(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++){let s=Math.max(-1,Math.min(1,samples[i]));view.setInt16(44+i*2,s<0?s*0x8000:s*0x7fff,true)}return buffer}
/* ---------- tooltips for icon-only controls ---------- */
const tipEl=document.createElement("div");tipEl.className="tooltip";tipEl.setAttribute("role","tooltip");document.body.append(tipEl);
let tipTarget=null,tipTimer=null;
function hideTip(){clearTimeout(tipTimer);tipTimer=null;tipTarget=null;tipEl.classList.remove("show")}
document.addEventListener("pointerover",e=>{
  const el=e.target.closest?e.target.closest("[data-tip]"):null;
  if(!el){if(tipTarget)hideTip();return}
  if(el===tipTarget)return;
  hideTip();
  const inNarrowSidebar=el.closest(".sidebar")&&$("sidebar").classList.contains("collapsed");
  if(!inNarrowSidebar&&!("tipAlways" in el.dataset))return;
  if("tipOverflow" in el.dataset){const t=el.querySelector(".sidebar-chat-title")||el.querySelector("span")||el;if(t.scrollWidth<=t.clientWidth+1)return}
  tipTarget=el;
  tipTimer=setTimeout(()=>{
    if(tipTarget!==el||!el.isConnected||el.hidden)return;
    const text=el.dataset.tip||el.textContent.trim();
    if(!text)return;
    tipEl.replaceChildren();tipEl.classList.toggle("has-sub",!!el.dataset.tipSub);
    tipEl.classList.toggle("tip-round","tipRound" in el.dataset);
    if(el.dataset.tipSub){
      const t=document.createElement("span");t.className="tip-title";t.textContent=text;
      const s=document.createElement("span");s.className="tip-sub";s.textContent=el.dataset.tipSub;
      tipEl.append(t,s);
    }else tipEl.textContent=text;
    tipEl.style.left="0px";tipEl.style.top="0px";
    const r=el.getBoundingClientRect(),w=tipEl.offsetWidth,h=tipEl.offsetHeight,pos=el.dataset.tipPos||"right";
    let x,y;
    if(pos==="top"){x=r.left+r.width/2-w/2;y=r.top-h-10}
    else if(pos==="bottom"){x=r.left+r.width/2-w/2;y=r.bottom+10}
    else{x=r.right+10;y=r.top+r.height/2-h/2}
    x=Math.max(8,Math.min(x,window.innerWidth-w-8));y=Math.max(8,Math.min(y,window.innerHeight-h-8));
    tipEl.style.left=x+"px";tipEl.style.top=y+"px";
    tipEl.classList.add("show");
  },280);
});
document.addEventListener("pointerdown",hideTip,true);
document.addEventListener("scroll",hideTip,true);
window.addEventListener("blur",hideTip);

/* ---------- sidebar: drag the edge to resize, collapse to a narrow icon bar ---------- */
const SB={min:236,max:400,def:254,narrow:68,collapseBelow:182,expandAbove:204};
const ICON_PANEL_CLOSE='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/></svg>';
const ICON_PANEL_OPEN='<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/></svg>';
const sidebarState={width:SB.def,collapsed:false};
let sbAnimTimer=null;
function sbMax(){return Math.max(SB.min,Math.min(SB.max,Math.round(window.innerWidth*0.45)))}
function clampSb(w){return Math.max(SB.min,Math.min(sbMax(),Math.round(w)))}
function renderSidebar(){
  const sb=$("sidebar");
  sb.classList.toggle("collapsed",sidebarState.collapsed);
  sb.style.setProperty("--sb-w",sidebarState.width+"px");
  const tg=$("sidebarToggle");
  tg.innerHTML=sidebarState.collapsed?ICON_PANEL_OPEN:ICON_PANEL_CLOSE;
  const label=sidebarState.collapsed?tr("Развернуть панель"):tr("Свернуть панель");
  tg.dataset.tip=label;tg.setAttribute("aria-label",label);tg.setAttribute("aria-expanded",String(!sidebarState.collapsed));
  const chatsButton=$("chatsButton");
  chatsButton.setAttribute("aria-hidden",String(!sidebarState.collapsed));
  chatsButton.tabIndex=sidebarState.collapsed?0:-1;
  $("sidebarResizer").setAttribute("aria-valuenow",String(sidebarState.collapsed?SB.narrow:sidebarState.width));
  applyConnectionLook(false,false,true);
}
function saveSidebar(){setSetting("sidebar_width",sidebarState.width);setSetting("sidebar_collapsed",sidebarState.collapsed)}
function animateSidebar(){
  const sb=$("sidebar");sb.classList.add("animating");
  clearTimeout(sbAnimTimer);sbAnimTimer=setTimeout(()=>sb.classList.remove("animating"),320);
}
function setSidebarCollapsed(v){
  if(sidebarState.collapsed===v)return;
  closeFloating();closeNavMenu();hideTip();animateSidebar();
  sidebarState.collapsed=v;renderSidebar();saveSidebar();
}
function initSidebar(){
  const s=state.settings||{},sb=$("sidebar");
  sidebarState.width=clampSb(Number(s.sidebar_width)||SB.def);
  sidebarState.collapsed=s.sidebar_collapsed===true;
  sb.classList.add("no-anim");renderSidebar();
  requestAnimationFrame(()=>requestAnimationFrame(()=>sb.classList.remove("no-anim")));
}
function setupSidebarControls(){
  const rz=$("sidebarResizer"),sb=$("sidebar");
  let dragging=false;
  rz.addEventListener("pointerdown",e=>{
    if(e.button!==0)return;
    dragging=true;rz.setPointerCapture(e.pointerId);document.body.classList.add("resizing");
    closeFloating();closeNavMenu();hideTip();e.preventDefault();
  });
  rz.addEventListener("pointermove",e=>{
    if(!dragging)return;
    const w=e.clientX-sb.getBoundingClientRect().left;
    if(sidebarState.collapsed){
      if(w>=SB.expandAbove){sidebarState.collapsed=false;sidebarState.width=clampSb(w);renderSidebar()}
    }else if(w<SB.collapseBelow){sidebarState.collapsed=true;renderSidebar()}
    else{sidebarState.width=clampSb(w);renderSidebar()}
  });
  const stop=()=>{if(!dragging)return;dragging=false;document.body.classList.remove("resizing");saveSidebar()};
  rz.addEventListener("pointerup",stop);rz.addEventListener("pointercancel",stop);
  rz.addEventListener("dblclick",()=>{
    closeFloating();animateSidebar();
    sidebarState.collapsed=false;sidebarState.width=SB.def;renderSidebar();saveSidebar();
  });
  rz.addEventListener("keydown",e=>{
    if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;
    e.preventDefault();animateSidebar();
    if(sidebarState.collapsed){if(e.key==="ArrowRight"){sidebarState.collapsed=false}}
    else if(e.key==="ArrowLeft"&&sidebarState.width<=SB.min){sidebarState.collapsed=true}
    else sidebarState.width=clampSb(sidebarState.width+(e.key==="ArrowRight"?16:-16));
    renderSidebar();saveSidebar();
  });
  window.addEventListener("resize",()=>{const w=clampSb(sidebarState.width);if(w!==sidebarState.width){sidebarState.width=w;renderSidebar()}});
  $("sidebarToggle").onclick=()=>setSidebarCollapsed(!sidebarState.collapsed);
  $("chatsButton").onclick=()=>openChatsPopup($("chatsButton"));
}
function openChatsPopup(anchor){
  if(floating&&floating.anchor===anchor){closeFloating();return}
  const menu=document.createElement("div");menu.className="float-menu chats-popup";menu.setAttribute("role","menu");
  const chats=[...state.chats].sort((a,b)=>(b.updated||0)-(a.updated||0));
  const head=document.createElement("div");head.className="sidebar-chats-heading";
  const ht=document.createElement("span");ht.textContent=tr("ВАШИ ЧАТЫ");
  head.append(ht);menu.append(head);
  const list=document.createElement("div");list.className="popup-list";
  if(!chats.length){const e=document.createElement("div");e.className="popup-empty";e.textContent=tr("Здесь появятся ваши разговоры");list.append(e)}
  chats.slice(0,SIDEBAR_CHAT_LIMIT).forEach(chat=>{
    const title=chat.title||tr("Новый чат");
    const row=document.createElement("div");row.className="popup-chat-row";
    const b=document.createElement("button");b.type="button";b.setAttribute("role","menuitem");
    b.className="float-item popup-chat-select"+(isOpenChat(chat)?" selected":"");
    const sp=document.createElement("span");sp.textContent=title;b.dataset.tip=title;b.dataset.tipAlways="";b.dataset.tipOverflow="";b.append(sp);
    b.onclick=()=>{closeFloating();openChat(chat)};
    const dots=document.createElement("button");dots.type="button";dots.className="chat-dots popup-chat-dots";dots.setAttribute("role","menuitem");
    dots.dataset.tip=tr("Действия");dots.dataset.tipAlways="";dots.setAttribute("aria-label",tr("Действия с чатом «{title}»",{title}));dots.setAttribute("aria-haspopup","menu");dots.textContent="•••";
    dots.onclick=e=>{e.stopPropagation();openChatMenu(dots,chat)};
    row.append(b,dots);list.append(row);
  });
  if(chats.length>SIDEBAR_CHAT_LIMIT){
    const b=document.createElement("button");b.type="button";b.className="float-item";b.textContent=tr("Открыть всю историю");b.onclick=()=>{closeFloating();setView("history")};list.append(b);
  }
  menu.append(list);menuKeys(menu);
  openFloating(anchor,menu,{side:"right"});
  const first=menu.querySelector(".float-item.selected")||menu.querySelector(".float-item");
  if(first)first.focus({preventScroll:true});
}

// Keep a single visibility transition per element so rapid toggles can reverse it.
const sidebarTransitions = new WeakMap();
function setShown(element, show, instant=false){
  const current=sidebarTransitions.get(element);
  if(current?.show===show||(!current&&element.hidden===!show))return;

  const readFrame=()=>{
    const style=getComputedStyle(element);
    return {
      height:element.getBoundingClientRect().height+"px",
      marginTop:style.marginTop,marginBottom:style.marginBottom,
      paddingTop:style.paddingTop,paddingBottom:style.paddingBottom,
      borderTopWidth:style.borderTopWidth,borderBottomWidth:style.borderBottomWidth,
      opacity:style.opacity,translate:style.translate
    };
  };
  const closed={height:"0px",marginTop:"0px",marginBottom:"0px",paddingTop:"0px",paddingBottom:"0px",borderTopWidth:"0px",borderBottomWidth:"0px",opacity:0,translate:"0px 12px"};
  const from=element.hidden?closed:readFrame();
  current?.animation.cancel();
  sidebarTransitions.delete(element);
  element.classList.remove("sidebar-visibility-transition");
  element.inert=!show;
  if(instant||matchMedia("(prefers-reduced-motion: reduce)").matches){
    element.hidden=!show;
    return;
  }
  element.hidden=false;
  if(!element.getClientRects().length){
    element.hidden=!show;
    return;
  }
  const to=show?readFrame():closed;
  element.classList.add("sidebar-visibility-transition");
  const animation=element.animate([from,to],{duration:show?340:300,easing:"cubic-bezier(.22,.61,.36,1)",fill:"both"});
  sidebarTransitions.set(element,{show,animation});
  animation.onfinish=()=>{
    if(sidebarTransitions.get(element)?.animation!==animation)return;
    element.hidden=!show;
    animation.cancel();
    element.classList.remove("sidebar-visibility-transition");
    sidebarTransitions.delete(element);
  };
}
const METRIC_CARDS=[["cpu_load","metricCpu","barCpu"],["gpu_load","metricGpu","barGpu"],["ram","metricRam","barRam"]];
function applyMetricCards(instant){
  const selected=state.settings.metrics || ["cpu_load","gpu_load","ram","model"];
  for(const [key,label] of METRIC_CARDS)setShown($(label).closest(".metric-card"),selected.includes(key),instant);
}

const sidebarChatList=$("sidebarChatList");
const sidebarChatBox=sidebarChatList.closest(".sidebar-chats");
let sidebarOverflowFrame=0;
function updateSidebarChatFade(){
  if(sidebarOverflowFrame)return;
  sidebarOverflowFrame=requestAnimationFrame(()=>{
    sidebarOverflowFrame=0;
    const {scrollTop,clientHeight,scrollHeight}=sidebarChatList;
    sidebarChatBox.classList.toggle("has-more",clientHeight>0&&scrollTop+clientHeight<scrollHeight-2);
  });
}
sidebarChatList.addEventListener("scroll",updateSidebarChatFade,{passive:true});
new ResizeObserver(updateSidebarChatFade).observe(sidebarChatList);
new MutationObserver(updateSidebarChatFade).observe(sidebarChatList,{childList:true});

let metricsTimer=null;
function monitoringOn(){return state.settings.monitoring===true}
function applyMonitoring(instant=false){
  const on=monitoringOn();
  applyMetricCards(true);
  setShown($("monitorSection"),on,instant);
  $("settingMonitoring").checked=on;
  $("metricOptions").classList.toggle("is-disabled",!on);
  document.querySelectorAll("[data-metric]").forEach(c=>c.disabled=!on);
  clearInterval(metricsTimer);metricsTimer=null;
  if(on){refreshMetrics();metricsTimer=setInterval(refreshMetrics,2500)}
}
const SIDEBAR_LABELS_KEY="kernelai.sidebarLabels";
function sidebarLabelPrefs(){
  try{const v=JSON.parse(localStorage.getItem(SIDEBAR_LABELS_KEY)||"null");return Array.isArray(v)?v:null}catch(e){return null}
}
function saveSidebarLabels(){
  const selected=[...document.querySelectorAll("[data-sidebar-label]:checked")].map(x=>x.dataset.sidebarLabel);
  try{localStorage.setItem(SIDEBAR_LABELS_KEY,JSON.stringify(selected))}catch(e){/* best-effort, like drafts */}
}
function applySidebarLabels(instant=false){
  const labels=sidebarLabelPrefs();
  const visible=!Array.isArray(labels)||labels.includes("connection");
  setShown($("connectionRow"),visible,instant);
  document.querySelector('[data-sidebar-label="connection"]').checked=visible;
  /* the two extra options only make sense while the status itself is shown */
  const options=$("connectionOptions");
  options.classList.toggle("is-disabled",!visible);
  options.querySelectorAll("input,button").forEach(c=>c.disabled=!visible);
  applyConnectionLook(instant);
}
/* ---------- Ollama indicator: caption on/off and the position of the dot (kept on this device) ---------- */
const CONN_KEY="kernelai.connection";
/* order of the places along the row; it decides which way the dot is "running" */
const CONN_ORDER={left:0,collapsed:.5,center:1,right:2};
function connPrefs(){
  let p={};try{p=JSON.parse(localStorage.getItem(CONN_KEY)||"{}")||{}}catch(e){}
  return {text:p.text!==false,pos:["left","center","right"].includes(p.pos)?p.pos:"left"};
}
function saveConnPrefs(p){try{localStorage.setItem(CONN_KEY,JSON.stringify(p))}catch(e){/* best-effort, like drafts */}}
let dotSpot=null;
/* light=true: called while the panel is dragged or toggled, so do nothing unless the dot has to change its place */
function applyConnectionLook(instant=false,slow=false,light=false){
  const row=$("connectionRow"),dot=$("connectionDot"),p=connPrefs();
  /* collapsed panel: always the centre of the narrow column; caption on: always the left edge */
  const spot=$("sidebar").classList.contains("collapsed")?"collapsed":(p.text?"left":p.pos);
  if(light&&dotSpot===spot)return;
  row.dataset.text=p.text?"on":"off";
  if(p.text)delete row.dataset.tipAlways;else row.dataset.tipAlways=""; /* no caption -> the tooltip tells the status */
  row.classList.toggle("dot-slow",slow);
  const moved=dotSpot!==null&&dotSpot!==spot;
  const from=dotSpot;dotSpot=spot;row.dataset.spot=spot;
  if(moved&&!instant&&!row.hidden&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
    dot.dataset.dir=CONN_ORDER[spot]>CONN_ORDER[from]?"right":"left";
    dot.classList.remove("is-moving");void dot.offsetWidth;dot.classList.add("is-moving");
  }
  /* settings page */
  $("settingConnText").checked=p.text;
  $("settingConnPos").value=p.pos;
  setShown($("connectionPosRow"),!p.text,instant);
  syncSegmented(true);
}
$("connectionDot").addEventListener("animationend",e=>e.currentTarget.classList.remove("is-moving"));
$("settingConnText").onchange=e=>{const p=connPrefs();p.text=e.target.checked;saveConnPrefs(p);applyConnectionLook(false,true)};
$("settingConnPos").onchange=e=>{const p=connPrefs();p.pos=e.target.value;saveConnPrefs(p);applyConnectionLook(false,true)};
function syncSegmented(instant=false){
  updateModelTrigger();
  document.querySelectorAll(".seg").forEach(seg=>{
    const sel=$(seg.dataset.for);
    let thumb=seg.querySelector(".seg-thumb");
    if(!thumb){thumb=document.createElement("span");thumb.className="seg-thumb";seg.prepend(thumb)}
    let active=null;
    seg.querySelectorAll("button").forEach(b=>{const on=b.dataset.value===sel.value;b.classList.toggle("active",on);if(on)active=b});
    if(!active||!active.offsetWidth)return;
    const animate=thumb.dataset.placed==="1"&&!instant;
    thumb.style.transition=animate?"":"none";
    thumb.style.width=active.offsetWidth+"px";thumb.style.height=active.offsetHeight+"px";
    thumb.style.transform=`translate(${active.offsetLeft}px,${active.offsetTop}px)`;
    thumb.dataset.placed="1";
    if(!animate){void thumb.offsetWidth;thumb.style.transition=""}
  });
}
let updateCheckSequence=0;
function clearUpdateStatus(){
  updateCheckSequence++;
  $("updateStatus").textContent="";
}
function showSettingsTab(name){
  if(name==="appearance")appearance.open();
  if(name!=="about")clearUpdateStatus();
  document.querySelectorAll(".settings-tab").forEach(t=>t.classList.toggle("active",t.dataset.tab===name));
  document.querySelectorAll(".settings-panel").forEach(p=>p.classList.toggle("active",p.id==="settings-"+name));
  syncSegmented(true);
}
async function init(){
  try{
    if(!api())throw new Error(tr("Не найден Python bridge. Запускайте приложение через main.py."));
    state.bootstrap=await api().bootstrap();state.settings=state.bootstrap.settings||{};state.chats=state.bootstrap.chats||[];state.models=state.bootstrap.models||[];
    if($("startupScreen"))$("startupScreen").hidden=true;
    lang=state.settings.language==="en"?"en":"ru";
    if(lang==="en"){document.documentElement.lang="en";translateDom(document.body)}
    syncModelSelect();setupSettings();renderWelcome();renderModels();renderSidebarChats();initSidebar();restoreDraft(null);setWindowMaximized(false);
    if(!state.models.length && state.bootstrap.model_catalog?.error){
      toast(tr("Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок."));
      console.error("Kernel AI model catalogue:", state.bootstrap.model_catalog);
    }
    if(state.bootstrap.history_error){toast("Файл истории повреждён или недоступен. Запись отключена, чтобы сохранить исходные данные.")}
    updateConnection();
    refreshConnection();
    if(!state.connectionPoll)state.connectionPoll=window.setInterval(refreshConnection,4000);
    $("installOllama").hidden=state.bootstrap.ollama.installed;
    if($("ollamaOnboarding"))$("ollamaOnboarding").hidden=!!state.bootstrap.ollama.installed;
    if($("ollamaEngineSection"))$("ollamaEngineSection").hidden=!state.bootstrap.ollama.portable;
    if($("updateOllamaEngine"))$("updateOllamaEngine").disabled=false;
    applyMonitoring(true);applySidebarLabels(true);
    refreshStartupData();
    scheduleUpdateCheck();
  }catch(e){
    console.error("Kernel AI startup:",e);
    if($("startupScreen"))$("startupScreen").hidden=true;
    if(!state.bootstrap){
      if($("ollamaOnboarding"))$("ollamaOnboarding").hidden=false;
      if($("ollamaOnboardingStatus")){
        $("ollamaOnboardingStatus").hidden=false;
        $("ollamaOnboardingStatus").textContent=tr("Не удалось проверить Ollama: {e}",{e:e.message||String(e)});
      }
    }else toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}));
  }
  finally{document.body.classList.remove("booting")}
}
window.addEventListener("chat_chunk",e=>handleChatEvent("chat_chunk",e.detail));
window.addEventListener("chat_stage",e=>handleChatEvent("chat_stage",e.detail));
window.addEventListener("chat_done",e=>handleChatEvent("chat_done",e.detail));
window.addEventListener("chat_error",e=>handleChatEvent("chat_error",e.detail));
window.addEventListener("history_changed",e=>{state.startupChatsUpdated=true;state.chats=e.detail||[];if(state.chatId&&!state.generating&&!state.editingMessage){const c=state.chats.find(x=>x.id===state.chatId);if(c)state.history=JSON.parse(JSON.stringify(c.messages||[]))}renderHistory();renderSidebarChats()});
window.addEventListener("model_progress",e=>{
  const d=e.detail||{},p=typeof d.progress==="number"?d.progress:null;
  const progressEl=$("progress-"+CSS.escape(d.id)),s=$("status-"+CSS.escape(d.id));
  if(progressEl&&p!==null)progressEl.style.width=(p*100)+"%";
  const transfer=transferDetails("model:"+d.id,{progress:p,downloaded:d.downloaded,total:d.total,speedBps:d.speed_bps,etaSeconds:d.eta_seconds});
  const detail=transfer||trb(d.text)||"";
  const cardDetail=p!==null?`${Math.round(p*100)}% · ${detail}`:detail;
  state.modelProgressText[d.id]=cardDetail;
  if(s)s.textContent=cardDetail;
  const m=state.models.find(x=>x.id===d.id);const name=m?m.name:d.id;
  taskSet("model:"+d.id,{title:()=>tr("Загрузка модели {name}",{name}),doneTitle:()=>tr("Модель {name} установлена",{name}),progress:p,transfer,state:"run"});
});
window.addEventListener("model_operation_done",e=>{
  const d=e.detail||{};state.modelPullId=null;state.modelPullSource=null;delete state.modelProgressText[d.id];state.models=d.models||[];syncModelSelect();renderModels();
  const id="model:"+d.id;
  if(d.cancelled)keepTaskResult(id,"cancelled",{cancelTitle:"Загрузка отменена"});
  else taskEnd(id,!!d.ok,trb(d.error));
  if(!d.ok)toast(trb(d.error)||tr("Ошибка модели"));
});
window.addEventListener("voice_install_status",e=>{
  const d=e.detail||{};const raw=d.text||"";const m=raw.match(/(\d{1,3})\s*%/);
  const label=raw.replace(/[:\s]*\d{1,3}\s*%/,"").trim();
  const progress=Number.isFinite(d.total)&&d.total>0?d.downloaded/d.total:(m?Math.min(1,Number(m[1])/100):null);
  const transfer=progress!=null?transferDetails("whisper",{progress,downloaded:d.downloaded,total:d.total}):"";
  taskSet("whisper",{title:()=>trb(label)||tr("Установка Whisper…"),doneTitle:()=>tr("Whisper установлен"),progress,transfer,state:"run"});
});
window.addEventListener("voice_install_done",e=>{
  const d=e.detail||{};
  if(d.ok){taskEnd("whisper",true);state.bootstrap.voice.ready=true;updateVoiceReadyText();toast(tr("Whisper установлен. Нажмите микрофон ещё раз."))}
  else taskEnd("whisper",false,trb(d.error));
});
window.addEventListener("tts_install_status",e=>{
  const d=e.detail||{};
  const progress=typeof d.progress==="number"?d.progress:null;
  const transfer=progress!=null?transferDetails("tts",{progress,downloaded:d.downloaded,total:d.total}):"";
  taskSet("tts",{title:()=>trb(d.text)||tr("Устанавливаю голос…"),doneTitle:()=>tr("Голос установлен"),progress,transfer,state:"run"});
});
window.addEventListener("tts_install_done",e=>{
  const d=e.detail||{};
  if(d.ok){taskEnd("tts",true);const txt=state.pendingSpeak;state.pendingSpeak=null;if(txt)speakText(txt)}
  else{taskEnd("tts",false,trb(d.error));state.pendingSpeak=null}
});
let ollamaTransferRate=0,ollamaTransferAt=0,ollamaTransferBytes=0;
function formatTransferBytes(bytes){
  const mb=lang==="en"?"MB":"МБ",gb=lang==="en"?"GB":"ГБ";
  if(bytes>=1024**3)return (bytes/1024**3).toFixed(2)+" "+gb;
  return (bytes/1024**2).toFixed(0)+" "+mb;
}
function formatTransferSpeed(bytesPerSecond){
  if(bytesPerSecond<1024**2)return `${Math.max(1,Math.round(bytesPerSecond/1024))} ${lang==="en"?"KB/s":"КБ/с"}`;
  return `${formatTransferBytes(bytesPerSecond)}/${lang==="en"?"s":"с"}`;
}
function formatTransferEta(seconds){
  seconds=Math.max(0,Math.ceil(seconds));
  const h=Math.floor(seconds/3600),m=Math.floor((seconds%3600)/60),s=seconds%60;
  if(h)return `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
  return `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
}
Object.assign(EN,{"Скачано":"Downloaded","Осталось":"left","Загрузка Ollama":"Downloading Ollama","Архив Ollama загружен, проверяю файлы…":"Ollama archive downloaded, checking files…","Ожидание данных загрузки…":"Waiting for download data…","Скорость рассчитывается…":"Calculating speed…","Подготовка загрузки…":"Preparing download…","Авто начинает с 8 192 токенов и увеличивает лимит для длинных чатов и больших файлов.":"Auto starts at 8,192 tokens and raises the limit for long chats and large files.","65 536":"65,536","131 072":"131,072","Не удалось экспортировать чат.":"Couldn't export the chat.","Не удалось сохранить экспорт.":"Couldn't save the export.","Экспорт сохранён":"Export saved","Загрузка Ollama": "Downloading Ollama", "Ollama готова":"Ollama is ready", "Ошибка загрузки: {e}":"Download error: {e}", "Повторить загрузку":"Retry download"});
Object.assign(EN,{"Флагманская":"Flagship","Для кода":"For coding","Точнее (около 470 МБ)":"More accurate (~470 MB)","Быстрее (около 140 МБ)":"Faster (~140 MB)"});
Object.assign(EN,{"Сначала дождитесь полного ответа":"Wait for the full response first","Не удалось озвучить":"Couldn't read this aloud","Пустой ответ озвучивания":"There is no text to read aloud","Запись пустая.":"The recording is empty.","Не удалось распознать речь.":"Couldn't recognize speech.","Не удалось распознать речь: {e}":"Couldn't recognize speech: {e}","Не удалось прочитать файл: {e}":"Couldn't read file: {e}","Не удалось отправить сообщение.":"Couldn't send the message.","Не удалось сохранить модель чата.":"Couldn't save the chat model.","Идёт генерация в другом чате. Дождитесь её завершения.":"A response is being generated in another chat. Wait for it to finish.","Идёт генерация. Дождитесь её завершения.":"A response is being generated. Wait for it to finish.","Как повторить?":"How should it be rewritten?","Другой вариант":"Another version","Короче":"Shorter","Подробнее":"More detail","Проще":"Simpler","Файл истории повреждён или недоступен. Запись отключена, чтобы сохранить исходные данные.":"The chat history file is damaged or unavailable. Saving is disabled to preserve the original data.","Не удалось сохранить настройку.":"Couldn't save the setting."});
window.addEventListener("setup_status",e=>{
  const d=e.detail||{},text=d.text||"",prev=tasks.get("ollama");
  $("ollamaOnboardingStatus").hidden=false;$("ollamaOnboardingStatus").textContent=trb(text);
  $("ollamaDownloadProgress").hidden=!!d.installed;$("ollamaDownloadTitle").textContent=trb(text);
  if($("ollamaDownloadPercent").textContent==="100%")$("ollamaDownloadDetails").textContent=tr("Архив Ollama загружен, проверяю файлы…");
  else if(!ollamaTransferAt)$("ollamaDownloadDetails").textContent=tr("Ожидание данных загрузки…");
  taskSet("ollama",{title:()=>trb(text),doneTitle:()=>tr("Ollama готова"),progress:d.installed||/Запускаю|Использую/.test(text)?null:(prev?prev.progress:null),transfer:/Устанавлива|Запускаю|Использую/.test(text)?"":(prev?prev.transfer:""),state:"run"});
});
window.addEventListener("setup_progress",e=>{
  const d=e.detail||{},p=typeof d.progress==="number"?d.progress:null;
  const now=performance.now(),bytes=Number(d.downloaded)||0,total=Number(d.total)||0;
  if(ollamaTransferAt&&now>ollamaTransferAt&&bytes>ollamaTransferBytes){
    const instant=(bytes-ollamaTransferBytes)*1000/(now-ollamaTransferAt);
    ollamaTransferRate=ollamaTransferRate?ollamaTransferRate*.65+instant*.35:instant;
  }
  ollamaTransferAt=now;ollamaTransferBytes=bytes;
  if(p!==null){
    const pct=Math.max(0,Math.min(1,p));
    $("ollamaDownloadFill").style.width=(pct*100)+"%";
    $("ollamaDownloadPercent").textContent=Math.round(pct*100)+"%";
    if(total>0&&ollamaTransferRate>0){
      const speed=formatTransferSpeed(ollamaTransferRate);
      const eta=formatTransferEta((total-bytes)/ollamaTransferRate);
      $("ollamaDownloadDetails").textContent=`${tr("Скачано")} ${formatTransferBytes(bytes)} / ${formatTransferBytes(total)} · ${speed} · ${tr("Осталось")} ${eta}`;
    }else if(total>0){
      $("ollamaDownloadDetails").textContent=`${tr("Скачано")} ${formatTransferBytes(bytes)} / ${formatTransferBytes(total)} · ${tr("Скорость рассчитывается…")}`;
    }else{
      $("ollamaDownloadDetails").textContent=`${tr("Скачано")} ${formatTransferBytes(bytes)} · ${tr("Скорость рассчитывается…")}`;
    }
  }
  const prev=tasks.get("ollama");
  const eta=total>0&&ollamaTransferRate>0?(total-bytes)/ollamaTransferRate:null;
  const transfer=transferDetails("ollama",{progress:p,downloaded:bytes>0?bytes:null,total:total>0?total:null,speedBps:ollamaTransferRate,etaSeconds:eta});
  taskSet("ollama",{title:prev?prev.title:()=>tr("Скачиваю Ollama…"),doneTitle:()=>tr("Ollama готова"),progress:p>0?p:null,transfer,state:"run"});
});
window.addEventListener("setup_done",async e=>{
  const d=e.detail||{};
  if(d.ok){
    taskEnd("ollama",true);
    if(!state.bootstrap)state.bootstrap={settings:state.settings,ollama:{installed:true,running:true}};
    state.bootstrap.ollama={...state.bootstrap.ollama,installed:true,running:true,portable:d.portable??state.bootstrap.ollama.portable};
    scheduleUpdateCheck();
    setTimeout(()=>$("ollamaDownloadProgress").hidden=true,1800);
    $("ollamaOnboarding").hidden=true;
    $("installOllama").hidden=true;
    $("ollamaEngineSection").hidden=!state.bootstrap.ollama.portable;
    $("updateOllamaEngine").disabled=false;
    updateConnection();
    if(d.engine_update){
      const message=d.unchanged?tr("У вас установлена последняя версия Ollama."):tr("Движок Ollama обновлён.");
      $("ollamaEngineStatus").textContent=message;toast(message);
    }else toast(tr("Ollama готова"));
    try{state.models=await api().get_models();syncModelSelect();renderModels()}catch(_){}
  }else{
    taskEnd("ollama",false);
    if(d.engine_update){
      $("ollamaDownloadProgress").hidden=true;
      $("updateOllamaEngine").disabled=false;
      $("ollamaEngineStatus").textContent=trb(d.error)||tr("Не удалось обновить Ollama: {e}",{e:""});
      toast($("ollamaEngineStatus").textContent);
      return;
    }
    $("ollamaDownloadProgress").hidden=true;
    $("ollamaOnboardingInstall").disabled=false;
    $("ollamaOnboardingInstall").dataset.retryStart=d.installed?"true":"false";
    $("ollamaOnboardingInstall").textContent=tr(d.installed?"Повторить запуск":"Повторить загрузку");
    if(d.installed){
      $("ollamaDownloadProgress").hidden=true;
      if(state.bootstrap)state.bootstrap.ollama={...state.bootstrap.ollama,installed:true,running:false};
      $("installOllama").hidden=true;
    }
    $("ollamaOnboardingStatus").hidden=false;
    $("ollamaOnboardingStatus").textContent=trb(d.error)||tr("Ошибка загрузки: {e}",{e:""});
    toast(trb(d.error)||tr("Ошибка загрузки: {e}",{e:""}));
  }
});
document.querySelectorAll(".nav-menu .nav-item").forEach(b=>b.onclick=()=>setView(b.dataset.view));
$("navMenuToggle").onclick=toggleNavMenu;
window.addEventListener("resize",closeNavMenu);
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("navMenu").hidden){closeNavMenu();$("navMenuToggle").focus()}});
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".profile-menu-wrap"))closeNavMenu()});
$("windowMinimize").onclick=()=>api().minimize_window();
$("windowMaximize").onclick=toggleWindowSize;
$("windowClose").onclick=async()=>{if(await confirmWindowClose())api().close_window()};
for(const region of document.querySelectorAll(".topbar .pywebview-drag-region"))region.ondblclick=toggleWindowSize;
$("newChat").onclick=newChat;
$("modelSelect").onchange=async()=>{
  /* the choice belongs to the open chat and is remembered with it; in a new chat it is saved with the first message */
  const id=$("modelSelect").value;
  const chatId=state.chatId;
  if(!chatId||!id)return;
  const c=state.chats.find(x=>x.id===chatId);
  const previous=c?c.model:undefined;
  if(c)c.model=id;
  let r=null;
  try{r=await api().set_chat_model(chatId,id)}catch(e){r={ok:false,error:(e&&e.message)||String(e)}}
  if(!r||!r.ok){
    /* roll the interface back to the model that is really stored */
    if(c)c.model=previous;
    if(previous&&state.chatId===chatId)setModelSelect(previous);
    toast((r&&r.error)||tr("Не удалось сохранить модель чата."));
  }
};
$("sendButton").onclick=send;$("promptInput").addEventListener("input",()=>{autoGrow();saveDraft()});
$("promptInput").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send()}});
$("attachButton").onclick=()=>openAttachmentMenu($("attachButton"));
$("fileInput").onchange=async e=>{
  const files=Array.from(e.target.files||[]);
  await attachFilesList(files);
  e.target.value="";
};
$("historySearch").oninput=()=>{clearTimeout(historySearchTimer);historySearchTimer=setTimeout(()=>renderHistory(true),180)};
$("refreshModels").onclick=()=>runWithSpinner($("refreshModels"),async()=>{
  try{
    const a=api(),r=await (a.refresh_models?a.refresh_models():a.get_models());   // older backend: fall back to the plain list
    state.models=Array.isArray(r)?r:r.models;syncModelSelect();renderModels();
    if(r&&r.error)toast(tr("Не удалось выполнить действие: {e}",{e:trb(r.error)}));
    else toast(tr("Обновлён список моделей"));
  }catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
});
$("installOllama").onclick=()=>installOllamaFlow();
$("customPull").onclick=async()=>{const id=$("customModelName").value.trim();if(!id)return toast(tr("Введите имя модели."));await pullModelFlow(id,"custom")};
$("settingTheme").onchange=e=>appearance.choose(e.target.value);
$("settingKeep").onchange=e=>setSetting("keep_alive",e.target.value);
function applyChatOptions(){
  $("settingCreativity").value=state.settings.creativity||"Сбалансированно";
  $("settingContext").value=state.settings.num_ctx_label||"Авто (по умолчанию)";
  syncSegmented(true);
}
function saveChatOptions(){
  setSetting("creativity",$("settingCreativity").value);
  setSetting("num_ctx_label",$("settingContext").value);
}
$("settingContext").onchange=saveChatOptions;
$("settingCreativity").onchange=saveChatOptions;
$("settingVoiceQuality").onchange=e=>setSetting("voice_quality",e.target.value);
$("settingVoiceLang").onchange=e=>setSetting("voice_lang",e.target.value);
$("settingTtsVoice").onchange=e=>setSetting("tts_voice",e.target.value);
$("settingTtsVolume").oninput=e=>{
  const value=Number(e.target.value);
  $("ttsVolumeValue").value=value+"%";
  setTtsVolume(value);
};
$("settingTtsVolume").onchange=e=>setTtsVolume(e.target.value);
$("settingAutoUpdates").onchange=e=>setSetting("suppress_update_prompts",!e.target.checked);
document.querySelectorAll("[data-metric]").forEach(c=>c.onchange=()=>{
  const selected=[...document.querySelectorAll("[data-metric]:checked")].map(x=>x.dataset.metric);
  setSetting("metrics",selected);
  applyMetricCards(false);
});
$("freeMemory").onclick=async()=>{try{const r=await api().free_memory();if(!r||!r.ok)throw new Error((r&&r.error)||"unknown error");toast(tr("Выгружено моделей: {n}",{n:r.count}))}catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}};
$("checkUpdates").onclick=()=>checkForUpdateAndPrompt(true);
$("copyLog").onclick=async()=>{try{const r=await api().get_log();if(await copyViaApi(r.text))toast(tr("Журнал скопирован"));else toast(tr("Не удалось скопировать"))}catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}};
$("openLog").onclick=async()=>{try{const r=await api().open_log_folder();if(!r.ok)toast(r.error)}catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}};
$("testVoice").onclick=()=>speakText(tr("Привет! Это проверка озвучивания Kernel AI."));
$("micButton").onclick=startMic;
$("settingLanguage").onchange=e=>{
  const v=e.target.value;
  setSetting("language",v);setLanguage(v);
  const vl=v==="en"?"English":"Русский";   // the voice language follows the app language, not the other way round
  $("settingVoiceLang").value=vl;setSetting("voice_lang",vl);
};
$("settingMonitoring").onchange=e=>{setSetting("monitoring",e.target.checked);applyMonitoring()};
document.querySelectorAll("[data-sidebar-label]").forEach(c=>c.onchange=()=>{saveSidebarLabels();applySidebarLabels()});
document.querySelectorAll('input[type="number"]').forEach(enhanceNumberInput);
if($("settingNumPredict"))$("settingNumPredict").onchange=e=>setSetting("num_predict",Number(e.target.value)||4096);
if($("settingShowThinking"))$("settingShowThinking").onchange=e=>setSetting("show_thinking",e.target.checked);
if($("settingSystemPrompt")){
  let spTimer=0;
  $("settingSystemPrompt").oninput=e=>{
    clearTimeout(spTimer);
    const val=e.target.value;
    spTimer=setTimeout(()=>setSetting("system_prompt",val),350);
  };
}
if($("ollamaOnboardingInstall"))$("ollamaOnboardingInstall").onclick=startOnboardingInstall;
if($("updateOllamaEngine"))$("updateOllamaEngine").onclick=updateOllamaEngine;
document.querySelectorAll(".seg button").forEach(b=>b.onclick=()=>{const sel=$(b.parentElement.dataset.for);sel.value=b.dataset.value;sel.dispatchEvent(new Event("change"));syncSegmented()});
document.querySelectorAll(".settings-tab").forEach(t=>t.onclick=()=>showSettingsTab(t.dataset.tab));
document.querySelectorAll("select.set-select").forEach(sel=>enhanceSelect(sel));
enhanceSelect($("modelSelect"),{wrapClass:"cselect-model",btnClass:"cs-btn model-btn",menuClass:"model-menu",align:"right",model:true});
$("modelTrigger").onclick=()=>{
  if(!modelChoices().length){setView("models");return}
  const panel=$("chatOptions"),trigger=$("modelTrigger");
  if(!panel.hidden){closeChatOptions();return}
  closeFloating();panel.hidden=false;
  const r=document.querySelector(".composer").getBoundingClientRect();
  panel.style.maxHeight=Math.max(0,r.top-14)+"px";
  panel.style.left=Math.max(8,r.right-panel.offsetWidth)+"px";
  panel.style.top=r.top-panel.offsetHeight-6+"px";
  trigger.setAttribute("aria-expanded","true");syncSegmented(true);
  panel.querySelector(".cs-btn").focus({preventScroll:true});
};
$("addChatModel").onclick=()=>setView("models");
document.addEventListener("pointerdown",e=>{
  if(!$("chatOptions").hidden&&!e.target.closest("#chatOptions,#modelTrigger,.float-menu[role=listbox]"))closeChatOptions();
});
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&!e.defaultPrevented&&!$("chatOptions").hidden){closeChatOptions();$("modelTrigger").focus()}
});
window.addEventListener("resize",closeChatOptions);

/* ---------- extras carried over from the main build ---------- */
/* promptInput-paste-fallback: handle image paste & Python clipboard fallback */
(function(){
  const input=$("promptInput");
  if(!input)return;
  input.addEventListener("paste",async e=>{
    const items=Array.from((e.clipboardData&&e.clipboardData.items)||[]);
    const imageFiles=items.filter(it=>it.kind==="file"&&it.type.startsWith("image/")).map(it=>it.getAsFile()).filter(Boolean);
    if(imageFiles.length){
      e.preventDefault();
      await attachFilesList(imageFiles);
      return;
    }
    // Prefer native paste; only intervene if clipboardData is empty
    const native=(e.clipboardData&&e.clipboardData.getData("text/plain"))||"";
    if(native)return; // let the browser handle it
    e.preventDefault();
    let t="";
    try{
      if(api()&&api().get_clipboard){
        const r=await api().get_clipboard();
        t=(r&&r.text)||"";
      }
    }catch(_){}
    if(!t)return;
    const start=input.selectionStart??input.value.length;
    const end=input.selectionEnd??input.value.length;
    input.setRangeText(String(t),start,end,"end");
    autoGrow();saveDraft();
  });
})();

async function attachFilesList(files){
  if(!files||!files.length)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  let used=[...state.attachments,...state.pendingAttachments].reduce((n,a)=>n+Math.floor((a.data||"").length*3/4)+(new TextEncoder().encode(a.text||"").length),0);
  state.fileReadPending=1;
  try{
    for(const f of files){
      if(f.size>MAX_ATTACHMENT_BYTES){toast(tr("{name}: файл больше {size} МБ.",{name:f.name,size:MAX_ATTACHMENT_BYTES/2**20}));continue}
      if(used+f.size>MAX_TOTAL_ATTACHMENT_BYTES){toast(tr("Суммарный размер вложений не должен превышать {size} МБ.",{size:MAX_TOTAL_ATTACHMENT_BYTES/2**20}));break}
      try{state.attachments.push(await readFile(f));used+=f.size}
      catch(err){toast(tr("Не удалось прочитать файл: {e}",{e:(err&&err.message)||String(err)}))}
    }
  }finally{state.fileReadPending=0;renderAttachments()}
}
(function setupDragAndDrop(){
  const zone=$("view-chat");
  if(!zone)return;
  let dragDepth=0;
  zone.addEventListener("dragenter",e=>{
    if(!e.dataTransfer||![...e.dataTransfer.types].includes("Files"))return;
    e.preventDefault();dragDepth++;zone.classList.add("drag-over");
  });
  zone.addEventListener("dragover",e=>{
    if(!e.dataTransfer||![...e.dataTransfer.types].includes("Files"))return;
    e.preventDefault();
  });
  zone.addEventListener("dragleave",()=>{
    dragDepth=Math.max(0,dragDepth-1);
    if(!dragDepth)zone.classList.remove("drag-over");
  });
  zone.addEventListener("drop",async e=>{
    e.preventDefault();dragDepth=0;zone.classList.remove("drag-over");
    const files=Array.from((e.dataTransfer&&e.dataTransfer.files)||[]);
    if(files.length)await attachFilesList(files);
  });
})();
function showUpdatePrompt(info){
  return new Promise(resolve=>{
    const previous=document.activeElement;
    const backdrop=document.createElement("div");backdrop.className="modal-backdrop";
    const modal=document.createElement("div");modal.className="modal";modal.setAttribute("role","dialog");modal.setAttribute("aria-modal","true");
    const title=document.createElement("h3");title.textContent=tr("Доступно обновление {v}",{v:info.version});modal.append(title);
    const message=document.createElement("p");message.textContent=info.notes||tr("Для установки приложение закроется и запустится снова после обновления.");modal.append(message);
    const actions=document.createElement("div");actions.className="modal-actions";
    const makeButton=(label,value,primary=false)=>{const button=document.createElement("button");button.type="button";button.className="set-button"+(primary?" primary":"");button.textContent=label;button.onclick=()=>finish(value);actions.append(button);return button};
    const finish=value=>{document.removeEventListener("keydown",onKey,true);backdrop.remove();if(previous&&previous.focus)previous.focus();resolve(value)};
    const later=makeButton(tr("Позже"),false);
    makeButton(tr("Больше не предлагать"),"never");
    const install=makeButton(tr("Обновить сейчас"),true,true);
    modal.append(actions);backdrop.append(modal);document.body.append(backdrop);
    function onKey(event){if(event.key==="Escape"){event.preventDefault();finish(false)}}
    document.addEventListener("keydown",onKey,true);
    backdrop.addEventListener("pointerdown",event=>{if(event.target===backdrop)finish(false)});
    install.focus();
  });
}
async function checkForUpdateAndPrompt(manual){
  const status=$("updateStatus");
  if(manual)status.textContent=tr("Проверяю обновления…");
  try{
    const result=await api().check_updates();
    if(!result||!result.ok){if(manual)status.textContent=tr("Ошибка: {e}",{e:trb(result&&result.error)||""});return}
    const info=result.update;
    if(!info){if(manual)status.textContent=tr("У вас актуальная версия.");return}
    status.textContent=tr("Новая версия {v} доступна.",{v:info.version});
    if(!manual&&state.settings.suppress_update_prompts===true)return;
    const choice=await showUpdatePrompt(info);
    if(choice==="never"){
      const saved=await api().update_setting("suppress_update_prompts",true);
      if(saved&&saved.ok)state.settings.suppress_update_prompts=true;
      else toast((saved&&saved.error)||tr("Не удалось сохранить настройку."));
    }else if(choice===true){
      await requestUpdateInstall(info);
    }
  }catch(error){if(manual)status.textContent=tr("Не удалось выполнить действие: {e}",{e:error.message||String(error)})}
}
function scheduleUpdateCheck(){
  if(!state.bootstrap?.ollama?.installed||state.settings.suppress_update_prompts===true||state.updateCheckScheduled)return;
  state.updateCheckScheduled=true;
  window.setTimeout(()=>checkForUpdateAndPrompt(false),1800);
}
async function requestUpdateInstall(info){
  taskSet("app-update",{title:()=>tr("Скачивание обновления"),doneTitle:()=>tr("Обновление готово"),progress:null,state:"run"});
  try{
    const result=await api().install_update(info);
    if(!result||!result.ok)throw new Error((result&&result.error)||tr("Не удалось установить обновление"));
  }catch(error){taskEnd("app-update",false);toast(tr("Ошибка: {e}",{e:error.message||String(error)}))}
}
window.addEventListener("app_update_status",event=>{
  const data=event.detail||{};
  taskSet("app-update",{title:()=>tr("Скачивание обновления"),doneTitle:()=>tr("Обновление готово"),progress:null,state:"run"});
  if($("updateStatus"))$("updateStatus").textContent=tr("Скачивание обновления");
});
window.addEventListener("app_update_progress",event=>{
  const data=event.detail||{};
  taskSet("app-update",{title:()=>tr("Скачивание обновления"),doneTitle:()=>tr("Обновление готово"),progress:typeof data.progress==="number"?data.progress:null,state:"run"});
});
window.addEventListener("app_update_ready",event=>{
  const data=event.detail||{};
  if(data.ok){
    taskEnd("app-update",true);
    saveDraft();
    if($("updateStatus"))$("updateStatus").textContent=tr("Обновление готово");
    window.setTimeout(()=>api().close_window(),900);
  }else{
    taskEnd("app-update",false);
    const message=tr("Не удалось установить обновление")+": "+trb(data.error||"");
    if($("updateStatus"))$("updateStatus").textContent=message;
    toast(message);
  }
});
async function updateOllamaEngine(){
  const button=$("updateOllamaEngine"),status=$("ollamaEngineStatus");
  ollamaTransferRate=0;ollamaTransferAt=0;ollamaTransferBytes=0;
  $("ollamaDownloadFill").style.width="0%";$("ollamaDownloadPercent").textContent="0%";
  $("ollamaDownloadDetails").textContent=tr("Ожидание данных загрузки…");
  button.disabled=true;status.textContent=tr("Проверяю обновления Ollama…");
  try{
    const result=await api().update_ollama_engine();
    if(!result||!result.ok)throw new Error((result&&result.error)||tr("Не удалось обновить Ollama: {e}",{e:""}));
  }catch(e){
    button.disabled=false;status.textContent=tr("Не удалось обновить Ollama: {e}",{e:e.message||String(e)});
  }
}
async function startOnboardingInstall(){
  const button=$("ollamaOnboardingInstall"),status=$("ollamaOnboardingStatus");
  const retryStart=button.dataset.retryStart==="true";
  ollamaTransferRate=0;ollamaTransferAt=0;ollamaTransferBytes=0;
  $("ollamaDownloadProgress").hidden=retryStart;$("ollamaDownloadTitle").textContent=tr(retryStart?"Запускаю Ollama…":"Скачиваю Ollama…");
  $("ollamaDownloadFill").style.width="0%";$("ollamaDownloadPercent").textContent="0%";
  $("ollamaDownloadDetails").textContent=tr("Ожидание данных загрузки…");
  button.disabled=true;button.textContent=tr(retryStart?"Запускаю Ollama…":"Загружаю…");status.hidden=false;status.textContent=tr(retryStart?"Проверяю установленную Ollama…":"Подготавливаю загрузку…");
  try{
    const r=await api().install_ollama();
    if(!r||!r.ok)throw new Error((r&&r.error)||tr("Не удалось запустить установку."));
  }catch(e){button.disabled=false;button.textContent=tr("Повторить загрузку");status.textContent=tr("Ошибка загрузки: {e}",{e:e.message||String(e)});}
}
Object.assign(EN,{"Повторить загрузку":"Retry download","Повторить запуск":"Try starting again","Загружаю…":"Downloading…","Запускаю Ollama…":"Starting Ollama…","Проверяю установленную Ollama…":"Checking the installed Ollama…","Подготавливаю загрузку…":"Preparing the download…","Ошибка загрузки: {e}":"Download error: {e}","Ошибка установки: {e}":"Installation error: {e}","Ollama уже запущена. Подключаюсь…":"Ollama is already running. Connecting…","Использую установленную Ollama. Запускаю…":"Using installed Ollama. Starting it…"});
/* Custom context menu: copy / paste / cut / select all */
(function(){
  let menu;
  function hide(){if(menu){menu.remove();menu=null}}
  function show(x,y,items){
    hide();
    menu=document.createElement("div");menu.className="ctx-menu";
    items.forEach(it=>{
      const b=document.createElement("button");b.type="button";b.textContent=it.label;
      b.disabled=!!it.disabled;
      b.onclick=async()=>{hide();try{await it.action()}catch(e){}};
      menu.append(b);
    });
    document.body.append(menu);
    const r=menu.getBoundingClientRect();
    menu.style.left=Math.min(x,window.innerWidth-r.width-8)+"px";
    menu.style.top=Math.min(y,window.innerHeight-r.height-8)+"px";
  }
  document.addEventListener("click",hide);
  document.addEventListener("keydown",e=>{if(e.key==="Escape")hide()});
  document.addEventListener("contextmenu",async e=>{
    const sel=window.getSelection();
    const inEditable=e.target.closest&&e.target.closest('textarea, input, [contenteditable="true"]');
    const inMessage=e.target.closest&&e.target.closest(".message-content");
    let selected=(sel&&String(sel))||"";
    if(inEditable&&(inEditable instanceof HTMLTextAreaElement||inEditable instanceof HTMLInputElement)){
      const a=inEditable.selectionStart??0,b=inEditable.selectionEnd??a;
      if(b>a)selected=inEditable.value.slice(a,b);
    }
    if(!inEditable&&!inMessage&&!selected)return;
    e.preventDefault();
    const items=[];
    if(selected){
      items.push({label:tr("Копировать"),action:async()=>{await copyViaApi(selected)}});
    }
    if(inEditable&&!inEditable.disabled&&!inEditable.readOnly){
      items.push({label:tr("Вставить"),action:async()=>{
        try{
          let t="";
          try{
            if(api()&&api().get_clipboard){
              const r=await api().get_clipboard();
              if(r&&typeof r.text==="string")t=r.text;
            }
          }catch(_){}
          if(!t){
            try{t=await navigator.clipboard.readText()}catch(_){}
          }
          if(t==null)t="";
          inEditable.focus();
          if(typeof inEditable.setRangeText==="function"){
            const start=inEditable.selectionStart??inEditable.value.length;
            const end=inEditable.selectionEnd??inEditable.value.length;
            inEditable.setRangeText(String(t),start,end,"end");
            inEditable.dispatchEvent(new Event("input",{bubbles:true}));
          }else{
            document.execCommand("insertText",false,String(t));
          }
        }catch(err){console.error(err);toast(tr("Не удалось вставить"))}
      }});
      if(selected)items.push({label:tr("Вырезать"),action:async()=>{
        await copyViaApi(selected);
        if(typeof inEditable.setRangeText==="function"){
          const start=inEditable.selectionStart,end=inEditable.selectionEnd;
          inEditable.setRangeText("",start,end,"end");
          inEditable.dispatchEvent(new Event("input",{bubbles:true}));
        }else{
          document.execCommand("delete",false);
        }
        inEditable.focus();
      }});
      items.push({label:tr("Выделить всё"),action:()=>{inEditable.focus();if(typeof inEditable.select==="function")inEditable.select()}});
    }else if(inMessage&&!selected){
      const text=inMessage.innerText||"";
      items.push({label:tr("Копировать всё"),action:async()=>{if(await copyViaApi(text))toast(tr("Скопировано"))}});
      items.push({label:tr("Выделить всё"),action:()=>{
        const range=document.createRange();range.selectNodeContents(inMessage);
        const s=window.getSelection();s.removeAllRanges();s.addRange(range);
      }});
    }
    if(items.length)show(e.clientX,e.clientY,items);
  });
})();

/* ---------- frameless window: Snap on drag and resize from the edges ---------- */
let windowIsMaximized=false;
let maximizeSyncTimer=0;
function syncWindowMaximized(){
  clearTimeout(maximizeSyncTimer);
  maximizeSyncTimer=setTimeout(async()=>{
    if(!api()||!api().is_window_maximized)return;
    try{
      windowIsMaximized=!!(await api().is_window_maximized());
      setWindowMaximized(windowIsMaximized);
    }catch(e){}
  },140);
}
window.addEventListener("resize",syncWindowMaximized);
(function setupWindowSnap(){
  let snapMode=null;
  const setHint=mode=>{
    snapMode=mode;
    document.body.classList.toggle("snap-max",mode==="max");
    document.body.classList.toggle("snap-left",mode==="left");
    document.body.classList.toggle("snap-right",mode==="right");
  };
  document.querySelectorAll(".pywebview-drag-region").forEach(region=>{
    region.addEventListener("mousedown",ev=>{
      if(ev.button!==0||ev.detail>1)return;
      if(ev.target.closest("button,a,input,select,textarea"))return;
      /* Start the native caption move: Windows then handles Snap, restore and
         the double-click maximize itself. The listeners below are a fallback
         for environments where the native call is unavailable. */
      if(api()&&api().start_window_drag){
        api().start_window_drag().then(r=>{
          /* the modal move loop swallows the real mouseup: finish the manual
             drag handlers so the window cannot keep following the cursor */
          if(r&&r.ok)window.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));
        }).catch(()=>{});
      }
      const move=event=>{
        const top=(screen.availTop||0)+2,left=(screen.availLeft||0)+2;
        const right=(screen.availLeft||0)+(screen.availWidth||screen.width)-2;
        if(event.screenY<=top)setHint("max");
        else if(event.screenX<=left)setHint("left");
        else if(event.screenX>=right)setHint("right");
        else setHint(null);
      };
      const up=()=>{
        window.removeEventListener("mousemove",move,true);
        window.removeEventListener("mouseup",up,true);
        const mode=snapMode;setHint(null);
        if(mode&&api()&&api().snap_window){
          api().snap_window(mode).then(()=>syncWindowMaximized()).catch(()=>{});
        }
      };
      window.addEventListener("mousemove",move,true);
      window.addEventListener("mouseup",up,true);
    });
  });
})();
/* Suggestion cards on the start screen: put the prepared prompt into the composer. */
document.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{
  const input=$("promptInput");input.value=b.dataset.prompt;autoGrow();saveDraft();input.focus();
});
setupSidebarControls();
let initStarted=false;
function startAppInitialization(){
  if(initStarted)return;
  // On a cold WebView2 start the bridge can be injected after this script ran.
  // Wait until the actual bootstrap method exists before starting.
  const bridge=api();
  if(!bridge||typeof bridge.bootstrap!=="function")return;
  initStarted=true;
  if(window.__kernelApiPoll)window.clearInterval(window.__kernelApiPoll);
  init();
}
window.addEventListener("pywebviewready",startAppInitialization,{once:true});
startAppInitialization();
window.__kernelApiPoll=window.setInterval(startAppInitialization,100);
if(initStarted&&window.__kernelApiPoll)window.clearInterval(window.__kernelApiPoll);
Object.assign(EN,{
  "Kernel AI загрузит автономный движок Ollama в папку данных приложения. Он нужен для запуска моделей на компьютере.":"Kernel AI will download the standalone Ollama engine into the app data folder. It is required to run models on this computer.",
  "{name}: файл больше {size} МБ.":"{name}: file is larger than {size} MB.",
  "Больше не предлагать":"Never offer again",
  "Вставить":"Paste",
  "Выделить всё":"Select all",
  "Вырезать":"Cut",
  "Движок Ollama обновлён.":"Ollama engine updated.",
  "Для установки приложение закроется и запустится снова после обновления.":"Kernel AI will close and restart to finish updating.",
  "Достигнут предел записи — {n} с. Распознаю записанное.":"Recording limit reached — {n} s. Recognizing what was recorded.",
  "Доступно обновление {v}":"Update {v} is available",
  "Загрузить Ollama":"Download Ollama",
  "Загрузить Ollama?":"Download Ollama?",
  "Загрузка другой модели уже выполняется.":"Another model download is already running.",
  "Код":"Code",
  "Копировать всё":"Copy all",
  "Не удалось вставить":"Couldn't paste",
  "Не удалось обновить Ollama: {e}":"Couldn't update Ollama: {e}",
  "Не удалось отменить загрузку.":"Couldn't cancel the download.",
  "Не удалось повторить ответ. Прежний ответ сохранён.":"Couldn't retry the reply. The previous reply is kept.",
  "Не удалось проверить Ollama: {e}":"Couldn't check Ollama: {e}",
  "Не удалось скопировать":"Couldn't copy",
  "Не удалось удалить чат":"Couldn't delete the chat",
  "Не удалось установить обновление":"Couldn't install the update",
  "Новая версия {v} доступна.":"Version {v} is available.",
  "Обновить сейчас":"Update now",
  "Обновление готово":"Update ready",
  "Ответ получен, но не сохранён: {e}":"The reply arrived but was not saved: {e}",
  "Отменить загрузку":"Cancel download",
  "Позже":"Later",
  "Проверяю обновления Ollama…":"Checking for Ollama updates…",
  "Проверяю обновления…":"Checking for updates…",
  "Размышления":"Reasoning",
  "Скачивание обновления":"Downloading update",
  "Суммарный размер вложений не должен превышать {size} МБ.":"Attachments must not exceed {size} MB in total.",
  "У вас установлена последняя версия Ollama.":"You already have the latest Ollama version.",
  "Устанавливаю…":"Installing…",
  "Чтобы скачивать модели, нужен движок Ollama. Загрузить его сейчас?":"The Ollama engine is needed to download models. Download it now?"
});

Object.assign(EN,{
  "Скорость":"Speed",
  "Осталось":"Time left",
  "Не хватает компонентов Visual C++":"Visual C++ components are missing",
  "Для озвучивания нужны компоненты Microsoft Visual C++. Установить их сейчас? Это разовая установка и может занять несколько минут.":"Reading aloud needs the Microsoft Visual C++ components. Install them now? This is a one-time setup and may take a few minutes.",
  "Не удалось установить Visual C++: {e}":"Couldn't install Visual C++: {e}",
  "Устанавливаю Visual C++…":"Installing Visual C++…",
  "Скачиваю Visual C++…":"Downloading Visual C++…",
  "Visual C++ установлен":"Visual C++ installed",
  "Для озвучивания не хватает компонентов Microsoft Visual C++.":"Reading aloud requires the Microsoft Visual C++ components."
});

