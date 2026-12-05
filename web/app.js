
async function copyViaApi(text){
  try{
    if(api()&&api().copy_text){const r=await api().copy_text(String(text||""));if(r&&r.ok)return true}
  }catch(e){}
  try{await navigator.clipboard.writeText(String(text||""));return true}catch(e){return false}
}
const $ = (id) => document.getElementById(id);
const state = {
  settings: {}, chats: [], models: [], history: [], chatId: null,
  attachments: [], attachmentDrafts: new Map(), taskId: null, generating: false, currentView: "chat",
  voiceStream: null, audioContext: null, processor: null, voiceChunks: [], fileReadPending: 0,
  lastAnswer: "", lastUserText: "",
  sendPending: false, pendingAttachments: [], earlyEvents: [], genChatId: null, liveRaw: "", liveBody: null, liveWrap: null,
  voiceSource: null, voiceRate: 16000, voiceSamples: 0, voiceLimitHit: false,
  micStarting: false, micStopping: false, transcribing: false
};
const api = () => window.pywebview && window.pywebview.api;
let toastTimer;
const DRAFT_PREFIX="kernelai.draft.";
const HISTORY_PAGE_SIZE=100;
const SIDEBAR_CHAT_LIMIT=100;
const MAX_ATTACHMENT_BYTES=512*2**20;
const MAX_TOTAL_ATTACHMENT_BYTES=512*2**20;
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
  const input=$("promptInput");if(!input)return;
  try{const value=input.value;if(value.trim())localStorage.setItem(draftKey(chatId),value);else localStorage.removeItem(draftKey(chatId))}catch(e){/* Drafts are best-effort when local storage is unavailable. */}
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
/* OS close path: Python cancels the close, we ask, then call close_window() only on yes */
window.beginCloseConfirm=async function beginCloseConfirm(){
  // OS close no longer uses this; kept for safety. Always request close without blocking.
  try{await api().close_window()}catch(e){}
};

/* ---------- language (Russian / English) ---------- */
const EN={"Свернуть": "Minimize", "Развернуть": "Maximize", "Закрыть": "Close", "Свернуть панель": "Collapse sidebar", "Развернуть панель": "Expand sidebar", "Новый чат": "New chat", "Ваши чаты": "Your chats", "Чаты": "Chats", "ВАШИ ЧАТЫ": "YOUR CHATS", "Здесь появятся ваши разговоры": "Your conversations will appear here", "МОНИТОРИНГ": "MONITORING", "ЦП": "CPU", "ГП": "GPU", "ГПУ": "GPU", "ОЗУ": "RAM", "Загрузка процессора": "CPU load", "Загрузка видеокарты": "GPU load", "Загрузка памяти": "RAM usage", "Модель: проверка…": "Model: checking…", "Подключение к Ollama…": "Connecting to Ollama…", "Локальный помощник": "Local assistant", "Меню": "Menu", "Открыть меню разделов": "Open sections menu", "Чат": "Chat", "Модели": "Models", "История": "History", "Настройки": "Settings", "Изменить ширину панели (двойной клик — сбросить)": "Resize sidebar (double-click to reset)", "Ваш локальный AI-помощник": "Your local AI assistant", "Выбрать модель": "Choose model", "Загрузка моделей…": "Loading models…", "ВАШ ЛОКАЛЬНЫЙ AI": "YOUR LOCAL AI", "О чём поговорим": "What shall we", "сегодня?": "talk about today?", "Ваши модели. Ваши данные. Ваш компьютер.": "Your models. Your data. Your computer.", "Объясни сложную тему простыми словами": "Explain a complex topic in simple words", "Объяснить тему": "Explain a topic", "Разобраться в сложном": "Make sense of hard things", "Помоги написать и улучшить код": "Help me write and improve code", "Написать код": "Write code", "Идеи и разработка": "Ideas and development", "Сделай краткое содержание текста": "Summarize this text", "Краткое содержание": "Summary", "Выделить главное": "Pick out the key points", "Прикрепить файлы": "Attach files", "Напишите сообщение…": "Type a message…", "Голосовой ввод": "Voice input", "Отправить": "Send", "Остановить": "Stop", "Enter — отправить · Shift + Enter — новая строка": "Enter to send · Shift + Enter for a new line", "Локальная обработка": "Processed locally", "Управляйте моделями, установленными на вашем компьютере.": "Manage the models installed on your computer.", "Установить Ollama": "Install Ollama", "↻ Обновить": "↻ Refresh", "Установить другую модель": "Install another model", "Введите имя модели из библиотеки Ollama.": "Enter a model name from the Ollama library.", "например, llama3.2:3b": "e.g. llama3.2:3b", "Установить": "Install", "Все ваши разговоры хранятся локально.": "All your conversations are stored locally.", "⌕  Поиск по истории…": "⌕  Search history…", "Изменения применяются сразу.": "Changes are applied instantly.", "Разделы настроек": "Settings sections", "Основные": "General", "Модель": "Model", "Голос": "Voice", "О приложении": "About", "Внешний вид": "Appearance", "Тема": "Theme", "Тёмная или светлая тема приложения.": "Dark or light app theme.", "Тёмная": "Dark", "Светлая": "Light", "Язык приложения": "App language", "Язык интерфейса. Язык голосового ввода переключится вместе с ним.": "Interface language. The voice input language switches with it.", "Боковая панель": "Sidebar", "Мониторинг системы": "System monitoring", "Показывает нагрузку на компьютер в боковой панели. По умолчанию выключен.": "Shows computer load in the sidebar. Off by default.", "Процессор": "Processor", "Видеокарта": "Graphics card", "Оперативная память": "Memory (RAM)", "Где работает модель": "Where the model runs", "Ответы": "Replies", "Стиль ответов": "Reply style", "Баланс точности и креативности.": "Balance between accuracy and creativity.", "Точнее": "Precise", "Баланс": "Balanced", "Креативнее": "Creative", "Сбалансированно": "Balanced", "Длина контекста": "Context length", "Сколько текста модель удерживает в разговоре.": "How much text the model keeps in a conversation.", "Авто (по умолчанию)": "Auto (default)", "Держать модель в памяти": "Keep model in memory", "Как долго модель остаётся загруженной после ответа.": "How long the model stays loaded after a reply.", "5 минут (по умолчанию)": "5 minutes (default)", "15 минут": "15 minutes", "1 час": "1 hour", "Пока открыта программа": "While the app is open", "Выгружать сразу после ответа": "Unload right after the reply", "Освободить память": "Free up memory", "Выгрузить все загруженные модели прямо сейчас.": "Unload all loaded models right now.", "Освободить": "Free up", "Оперативная память ": "Memory ", "Качество распознавания": "Recognition quality", "Whisper распознаёт речь локально на вашем компьютере.": "Whisper recognizes speech locally on your computer.", "Точнее (small, около 470 МБ)": "More accurate (small, ~470 MB)", "Быстрее (base, около 140 МБ)": "Faster (base, ~140 MB)", "Язык речи": "Speech language", "Русский": "Russian", "Авто": "Auto", "Озвучивание ответов": "Reading replies aloud", "Piper читает ответы вслух локальным голосом.": "Piper reads replies aloud with a local voice.", "Прослушать": "Preview", "Обновления": "Updates", "Версия": "Version", "Проверьте, есть ли новая версия Kernel AI.": "Check whether a new version of Kernel AI is available.", "Проверить": "Check", "Проверять при запуске": "Check on startup", "Проверять обновления при запуске": "Check for updates on startup", "Журнал ошибок": "Error log", "Технический журнал": "Technical log", "Только техническая информация, без текста ваших переписок.": "Technical information only, without the text of your conversations.", "Скопировать": "Copy", "Открыть папку": "Open folder", "Ок": "OK", "Отмена": "Cancel", "Не сейчас": "Not now", "Понятно": "Got it", "Разрешить": "Allow", "Не разрешать": "Don't allow", "Переименовать чат": "Rename chat", "Название чата": "Chat name", "Сохранить": "Save", "Название изменено": "Name changed", "Не удалось переименовать чат": "Couldn't rename the chat", "Удалить чат?": "Delete chat?", "«{title}» будет удалён без возможности восстановления.": "\"{title}\" will be deleted permanently.", "Удалить": "Delete", "Чат удалён": "Chat deleted", "Переименовать": "Rename", "Управление локальными моделями": "Manage local models", "Ваши разговоры": "Your conversations", "Параметры приложения": "App preferences", "Я": "Me", "Копировать": "Copy", "Скопировано": "Copied", "Озвучить": "Read aloud", "Повторить": "Retry", "Изменить": "Edit", "Нет моделей — откройте «Модели»": "No models — open \"Models\"", "Модели не найдены.": "No models found.", "Проверьте наличие models.json рядом с main.py.": "Make sure models.json is next to main.py.", "Путь каталога: {path}": "Catalogue path: {path}", "не определён": "not defined", "Локальная языковая модель.": "Local language model.", "Установлена": "Installed", "Удалить модель?": "Delete model?", "{name} будет удалена с компьютера.": "{name} will be removed from your computer.", "Модель удалена": "Model deleted", "Загрузка модели началась": "Model download started", "Действия": "Actions", "Действия с чатом «{title}»": "Actions for chat \"{title}\"", "История пуста или ничего не найдено.": "History is empty or nothing was found.", "{n} сообщений": "{n} messages", "Открыть": "Open", "Имя": "Rename", "Экспорт": "Export", "Убрать {name}": "Remove {name}", "Сначала установите или выберите модель.": "Install or select a model first.", "Думаю…": "Thinking…", "{n} ток/с": "{n} tok/s", " · контекст ~{n} токенов": " · context ~{n} tokens", "Ошибка: {e}": "Error: {e}", "Модель: не загружена": "Model: not loaded", "Whisper готов к работе.": "Whisper is ready.", "При первом использовании компоненты будут скачаны.": "Components can be downloaded on first use.", "Не удалось воспроизвести звук.": "Could not play the audio.", "Идёт запись… нажмите микрофон, чтобы закончить.": "Recording… press the microphone to finish.", "Не удалось включить микрофон: {e}": "Could not turn on the microphone: {e}", "Распознаю речь локально…": "Recognizing speech locally…", "Не найден Python bridge. Запускайте приложение через main.py.": "Python bridge not found. Launch the app via main.py.", "Не удалось загрузить каталог моделей. Проверьте models.json и журнал ошибок.": "Couldn't load the model catalogue. Check models.json and the error log.", "Ollama подключена": "Ollama connected", "Ollama не запущена": "Ollama is not running", "Ollama не установлена. Её можно установить со страницы моделей.": "Ollama is not installed. You can install it from the Models page.", "Ошибка модели": "Model error", "Можно прикрепить не более четырёх файлов.": "You can attach up to four files.", "{name}: файл больше 25 МБ.": "{name}: file is larger than 25 MB.", "Введите имя модели.": "Enter a model name.", "Выгружено моделей: {n}": "Models unloaded: {n}", "Доступна версия {v}. Установка обновления пока требует отдельной проверки.": "Version {v} is available. Installing updates still needs a separate check.", "У вас актуальная версия.": "You are up to date.", "Журнал скопирован": "Log copied", "Привет! Это проверка озвучивания Kernel AI.": "Hello! This is a Kernel AI speech test.", "Загружаю модель в память": "Loading the model into memory", "Анализирую запрос": "Analyzing the request", "Думаю": "Thinking", "Скачиваю Ollama…": "Downloading Ollama…", "Устанавливаю Ollama…": "Installing Ollama…", "Скачиваю Visual C++": "Downloading Visual C++", "Скачиваю движок Whisper": "Downloading the Whisper engine", "Скачиваю движок Whisper…": "Downloading the Whisper engine…", "Скачиваю модель Whisper": "Downloading the Whisper model", "Скачиваю модель распознавания речи…": "Downloading the speech model…", "Установить Ollama?": "Install Ollama?", "Ollama — это программа, которая запускает нейросети на вашем компьютере; без неё чат не работает. Установщик будет скачан с официального сайта ollama.com и установлен автоматически. Это может занять несколько минут.": "Ollama is the program that runs neural networks on your computer; the chat does not work without it. The installer will be downloaded from the official ollama.com site and installed automatically. This may take a few minutes.", "Сначала нужна Ollama": "Ollama is needed first", "Чтобы скачивать модели, нужна Ollama, но она ещё не установлена. Установить Ollama сейчас?": "Downloading models requires Ollama, which is not installed yet. Install Ollama now?", "Установить модель?": "Install the model?", "Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?": "The model {name}{size} will be downloaded. This may take a while and use disk space. Install it?", "Установить распознавание речи?": "Install speech recognition?", "Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?": "Voice input needs Whisper. It runs on your computer and never sends your speech to the internet. About {size} will be downloaded; if Visual C++ components are missing, they will be installed too. Install now?", "Установить голос для озвучивания?": "Install a voice for reading aloud?", "Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?": "Reading aloud needs the Piper voice \"{voice}\". It runs on your computer. Download and install it now?", "Разрешить доступ к микрофону?": "Allow microphone access?", "Kernel AI использует микрофон только пока вы записываете голос. Запись обрабатывается на вашем компьютере и никуда не отправляется.": "Kernel AI uses the microphone only while you are recording. The recording is processed on your computer and is not sent anywhere.", "Нет доступа к микрофону": "No microphone access", "Система запретила доступ к микрофону. Откройте Параметры Windows → Конфиденциальность → Микрофон, разрешите доступ приложениям и попробуйте снова.": "The system blocked microphone access. Open Windows Settings → Privacy → Microphone, allow access for apps, and try again.", "Не удалось запустить установку.": "Couldn't start the installation.", "Готово": "Done", "Не удалось установить": "Installation failed", "Ollama установлена": "Ollama installed", "Whisper установлен": "Whisper installed", "Голос установлен": "Voice installed", "Модель {name} установлена": "Model {name} installed", "Загрузка модели {name}": "Downloading model {name}", "Установка Whisper…": "Installing Whisper…", "Устанавливаю голос…": "Installing the voice…", "Подготавливаю распознавание речи…": "Preparing speech recognition…", "Whisper установлен. Нажмите микрофон ещё раз.": "Whisper is installed. Press the microphone again.", "Не удалось установить Whisper: {e}": "Could not install Whisper: {e}", "Не удалось установить голос: {e}": "Could not install the voice: {e}", "Ошибка установки: {e}": "Installation error: {e}", "Готовлю озвучивание…": "Preparing speech…"};
Object.assign(EN,{"Удалить сообщение?":"Delete message?","Сообщение и ответ модели на него будут удалены.":"The message and the model's reply to it will be deleted.","Сообщение будет удалено.":"The message will be deleted.","Это последнее сообщение, поэтому чат тоже будет удалён.":"This is the last message, so the chat will be deleted too.","Сообщение удалено":"Message deleted","Не удалось удалить сообщение":"Couldn't delete the message","Изменить сообщение?":"Edit message?","Сообщения после него будут удалены, когда вы отправите изменённый текст.":"The messages after it will be removed once you send the edited text.","Изображение":"Image","Открыть изображение":"Open image"});
let lang="ru";
function tr(ru,vars){
  let s=(lang==="en"&&EN[ru]!==undefined)?EN[ru]:ru;
  if(vars)s=s.replace(/\{(\w+)\}/g,(m,k)=>vars[k]!==undefined?vars[k]:m);
  return s;
}
Object.assign(EN,{"Закрыть приложение?":"Close the app?","Текст черновика сохранён. Прикреплённые файлы и текущая генерация не сохраняются. Закрыть?":"Your draft text is saved. Attached files and the current response will not be saved. Close?","Продолжить работу":"Keep working","Показать ещё":"Show more","Открыть всю историю":"Open full history","Восстановить":"Restore","Дождитесь обработки вложений.":"Wait for the attachments to finish processing.","Удаление модели":"model deletion","перемещение окна":"window movement","Не удалось выполнить действие: {e}":"Couldn't complete the action: {e}","Не удалось сохранить настройку: {e}":"Couldn't save the setting: {e}"});
/* texts that come from the Python side */
Object.assign(EN,{"Нет моделей — откройте «":"No models — open “"});
Object.assign(EN,{"Прикрепить файл":"Attach a file","Выберите тип файла":"Choose a file type","Изображения":"Images","Фотографии и другие картинки":"Photos and other images","PDF-документ":"PDF document","Документы PDF":"PDF documents","Документ Word":"Word document","Файлы DOCX":"DOCX files","Текст и код":"Text and code","TXT, CSV, JSON и исходный код":"TXT, CSV, JSON, and source code","Все файлы":"All files","Любой формат файла":"Any file format","{name}: файл больше {size} МБ.":"{name}: file is larger than {size} MB.","Суммарный размер вложений не должен превышать {size} МБ.":"Attachments must not exceed {size} MB in total."});
function trb(s){
  if(lang!=="en"||!s)return s;
  if(EN[s]!==undefined)return EN[s];
  return s.replace(/^Модель:/,"Model:").replace("не загружена","not loaded").replace(/ из /g," of ").replace(/ГБ/g,"GB").replace(/МБ/g,"MB").replace(/Мбит\/с/g,"Mbit/s").replace(/осталось/g,"left");
}
const CYR=/[А-Яа-яЁё]/;
const I18N_ATTRS=["placeholder","title","aria-label","data-tip","data-prompt"];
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
  root.querySelectorAll("[placeholder],[title],[aria-label],[data-tip],[data-prompt]").forEach(el=>{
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
function taskSet(id,patch){
  const cur=tasks.get(id)||{id,state:"run",progress:null,title:()=>"",doneTitle:()=>tr("Готово"),ts:0};
  Object.assign(cur,patch,{ts:Date.now()});
  clearTimeout(taskTimers[id]);tasks.set(id,cur);renderTasks();
}
function taskEnd(id,ok){
  const cur=tasks.get(id);if(!cur)return;
  Object.assign(cur,{state:ok?"done":"error",progress:ok?1:cur.progress,ts:Date.now()});
  renderTasks();clearTimeout(taskTimers[id]);
  taskTimers[id]=setTimeout(()=>{tasks.delete(id);renderTasks()},ok?2400:6000);
}
function renderTasks(){
  const slot=$("taskSlot"),list=[...tasks.values()];
  document.querySelector(".topbar").classList.toggle("has-task",list.length>0);
  if(!list.length){slot.hidden=true;return}
  const running=list.filter(x=>x.state==="run");
  const cur=(running.length?running:list).sort((a,b)=>b.ts-a.ts)[0];
  slot.hidden=false;slot.dataset.state=cur.state;
  $("taskTitle").textContent=cur.state==="done"?cur.doneTitle():cur.state==="error"?tr("Не удалось установить"):cur.title();
  const pct=cur.progress!=null?Math.round(Math.max(0,Math.min(1,cur.progress))*100)+"%":"";
  const extra=running.length>1?"+"+(running.length-1):"";
  $("taskMeta").textContent=cur.state==="done"?"✓":cur.state==="error"?"!":[extra,pct].filter(Boolean).join(" · ");
  const fill=$("taskFill");
  fill.parentElement.classList.toggle("indeterminate",cur.state==="run"&&cur.progress==null);
  fill.style.width=cur.progress!=null?(Math.max(0,Math.min(1,cur.progress))*100)+"%":"";
}

/* ---------- install flows: always ask first ---------- */
function confirmInstall(title,message,okText){
  return uiConfirm({title,message,confirmText:okText||tr("Установить"),cancelText:tr("Не сейчас")});
}
async function installOllamaFlow(skipAsk){
  if(!skipAsk){
    const ok=await confirmInstall(tr("Установить Ollama?"),tr("Ollama — это программа, которая запускает нейросети на вашем компьютере; без неё чат не работает. Установщик будет скачан с официального сайта ollama.com и установлен автоматически. Это может занять несколько минут."));
    if(!ok)return false;
  }
  taskSet("ollama",{title:()=>tr("Скачиваю Ollama…"),doneTitle:()=>tr("Ollama установлена"),progress:null,state:"run"});
  const r=await api().install_ollama();
  if(!r||!r.ok){taskEnd("ollama",false);toast((r&&r.error)||tr("Не удалось запустить установку."))}
  return true;
}
async function pullModelFlow(id){
  const m=state.models.find(x=>x.id===id);
  const name=m?m.name:id;
  if(!state.bootstrap.ollama.installed){
    const go=await confirmInstall(tr("Сначала нужна Ollama"),tr("Чтобы скачивать модели, нужна Ollama, но она ещё не установлена. Установить Ollama сейчас?"),tr("Установить Ollama"));
    if(go)await installOllamaFlow(true);
    return;
  }
  const size=m&&m.size?" ("+m.size+")":"";
  const ok=await confirmInstall(tr("Установить модель?"),tr("Будет скачана модель {name}{size}. Это может занять время и место на диске. Установить?",{name,size}));
  if(!ok)return;
  taskSet("model:"+id,{title:()=>tr("Загрузка модели {name}",{name}),doneTitle:()=>tr("Модель {name} установлена",{name}),progress:null,state:"run"});
  const r=await api().pull_model(id);
  if(!r||!r.ok){taskEnd("model:"+id,false);toast((r&&r.error)||tr("Не удалось запустить установку."))}
}
async function installWhisperFlow(){
  const base=/base/.test(state.settings.voice_quality||"");
  const ok=await confirmInstall(tr("Установить распознавание речи?"),tr("Для голосового ввода нужен Whisper. Он работает на вашем компьютере и не отправляет вашу речь в интернет. Нужно скачать примерно {size}; если в системе нет компонентов Visual C++, они тоже будут установлены. Установить сейчас?",{size:sizeMb(base?140:470)}));
  if(!ok)return;
  taskSet("whisper",{title:()=>tr("Подготавливаю распознавание речи…"),doneTitle:()=>tr("Whisper установлен"),progress:null,state:"run"});
  const r=await api().prepare_voice();
  if(!r||!r.ok){taskEnd("whisper",false);toast((r&&r.error)||tr("Не удалось запустить установку."))}
}
async function installVoiceFlow(voice,text){
  const ok=await confirmInstall(tr("Установить голос для озвучивания?"),tr("Для озвучивания нужен голос Piper «{voice}». Он работает на вашем компьютере. Скачать и установить его сейчас?",{voice:voice||""}));
  if(!ok)return;
  state.pendingSpeak=text;
  taskSet("tts",{title:()=>tr("Устанавливаю голос…"),doneTitle:()=>tr("Голос установлен"),progress:null,state:"run"});
  const r=await api().prepare_tts();
  if(!r||!r.ok){taskEnd("tts",false);state.pendingSpeak=null;toast((r&&r.error)||tr("Не удалось запустить установку."))}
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
function closeFloating(){
  if(!floating)return;
  const f=floating;floating=null;
  f.menu.remove();f.anchor.classList.remove("open");
  if(f.onClose)f.onClose();
}
function openFloating(anchor,menu,opts={}){
  closeFloating();
  document.body.append(menu);
  const r=anchor.getBoundingClientRect();
  if(opts.matchWidth)menu.style.minWidth=r.width+"px";
  menu.style.visibility="hidden";menu.style.left="0px";menu.style.top="0px";
  const mw=menu.offsetWidth,mh=menu.offsetHeight;
  let left,top;
  if(opts.side==="right"){left=r.right+10;top=Math.max(8,Math.min(r.top,window.innerHeight-mh-8))}
  else{left=opts.align==="right"?r.right-mw:r.left;top=r.bottom+6;if(top+mh>window.innerHeight-8)top=Math.max(8,r.top-mh-6)}
  left=Math.max(8,Math.min(left,window.innerWidth-mw-8));
  menu.style.left=left+"px";menu.style.top=top+"px";menu.style.visibility="";
  anchor.classList.add("open");
  floating={menu,anchor,onClose:opts.onClose};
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
document.addEventListener("pointerdown",e=>{if(floating&&!floating.menu.contains(e.target)&&!floating.anchor.contains(e.target))closeFloating()});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&floating){const a=floating.anchor;closeFloating();a.focus()}});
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
  if(opts.pulse){const d=document.createElement("span");d.className="model-pulse";btn.prepend(d)}
  sel.classList.remove("set-select");sel.classList.add("cs-native");sel.tabIndex=-1;sel.setAttribute("aria-hidden","true");
  sel.parentNode.insertBefore(wrap,sel);wrap.append(btn,sel);
  const update=()=>{const o=sel.options[sel.selectedIndex];label.textContent=o?o.textContent:"";if(opts.pulse)btn.classList.toggle("is-empty",!desc.get.call(sel))};
  const desc=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value");
  Object.defineProperty(sel,"value",{configurable:true,get(){return desc.get.call(this)},set(v){desc.set.call(this,v);update()}});
  new MutationObserver(update).observe(sel,{childList:true,subtree:true,characterData:true});
  sel.addEventListener("change",update);
  update();
  const open=()=>{
    if(floating&&floating.anchor===btn){closeFloating();return}
    const menu=document.createElement("div");menu.className="float-menu"+(opts.menuClass?" "+opts.menuClass:"");menu.setAttribute("role","listbox");
    [...sel.options].forEach((o,i)=>{
      const it=document.createElement("button");it.type="button";
      const chosen=i===sel.selectedIndex;
      it.className="float-item"+(chosen?" selected":"");it.setAttribute("role","option");it.setAttribute("aria-selected",String(chosen));
      const t=document.createElement("span");t.textContent=o.textContent;it.append(t);
      it.onclick=()=>{closeFloating();if(sel.selectedIndex!==i){sel.selectedIndex=i;update();sel.dispatchEvent(new Event("change"))}btn.focus()};
      menu.append(it);
    });
    menuKeys(menu);
    openFloating(btn,menu,{matchWidth:true,align:opts.align,onClose:()=>btn.setAttribute("aria-expanded","false")});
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
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  const ok=await uiConfirm({title:tr("Удалить чат?"),message:tr("«{title}» будет удалён без возможности восстановления.",{title:chat.title||tr("Новый чат")}),confirmText:tr("Удалить"),danger:true});
  if(!ok)return;
  let r=null;
  try{r=await api().delete_chat(chat.id)}catch(e){r={ok:false,error:(e&&e.message)||String(e)}}
  /* the success message is shown only when the backend confirms that the history file was really rewritten */
  if(!r||!r.ok){toast((r&&r.error)||tr("Не удалось удалить чат"));return}
  if(state.genChatId===chat.id)abandonGeneration();
  discardChatDraft(chat.id);
  if(state.chatId===chat.id){state.attachments.forEach(a=>{if(a.preview&&a.preview.startsWith("blob:"))URL.revokeObjectURL(a.preview)});state.attachments=[];renderAttachments()}
  state.chats=await api().get_chats();renderHistory();renderSidebarChats();
  if(state.chatId===chat.id)newChat();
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
  if(floating&&floating.anchor===anchor){closeFloating();return}
  const menu=document.createElement("div");menu.className="float-menu";menu.setAttribute("role","menu");
  const item=(label,icon,cls,fn)=>{
    const b=document.createElement("button");b.type="button";b.className="float-item "+cls;b.setAttribute("role","menuitem");
    b.innerHTML=icon+"<span></span>";b.lastChild.textContent=label;b.onclick=()=>{closeFloating();fn()};return b;
  };
  menu.append(item(tr("Переименовать"),ICON_EDIT,"",()=>renameChat(chat)),item(tr("Удалить"),ICON_TRASH,"danger",()=>deleteChat(chat)));
  menuKeys(menu);
  openFloating(anchor,menu,{align:"right"});
  menu.firstElementChild.focus({preventScroll:true});
}

function toast(message) {
  const el = $("toast"); el.textContent = message; el.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}
function safe(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function markdown(text) {
  let s = safe(text);
  const blocks = [];
  s = s.replace(/```([\w+-]*)\n?([\s\S]*?)```/g, (_,lang,code) => {
    blocks.push(`<pre><code>${code.trim()}</code></pre>`); return `@@BLOCK${blocks.length-1}@@`;
  });
  s = s.replace(/^### (.+)$/gm,'<h3>$1</h3>').replace(/^## (.+)$/gm,'<h2>$1</h2>').replace(/^# (.+)$/gm,'<h1>$1</h1>');
  s = s.replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*(.+?)\*/g,'<em>$1</em>').replace(/`([^`]+)`/g,'<code>$1</code>');
  s = s.replace(/(?:^|\n)[-*] (.+)/g, (m,x)=>`\n<li>${x}</li>`).replace(/(?:^|\n)(\d+)\. (.+)/g,(m,n,x)=>`\n<li>${x}</li>`);
  s = s.split(/\n{2,}/).map(part => {
    if (/^@@BLOCK\d+@@$/.test(part)) return part;
    if (/^(<h[1-3]>|<li>)/.test(part)) return part;
    return `<p>${part.replace(/\n/g,'<br>')}</p>`;
  }).join('');
  s = s.replace(/(<li>[\s\S]*?<\/li>)+/g,m=>`<ul>${m}</ul>`);
  return s.replace(/@@BLOCK(\d+)@@/g,(_,i)=>blocks[Number(i)]);
}
function setView(name) {
  state.currentView = name;
  $("modelPicker").hidden = name !== "chat";
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`view-${name}`));
  document.querySelectorAll(".nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  const titles = {chat:[tr("Чат"),tr("Ваш локальный AI-помощник")],models:[tr("Модели"),tr("Управление локальными моделями")],history:[tr("История"),tr("Ваши разговоры")],settings:[tr("Настройки"),tr("Параметры приложения")]};
  $("pageTitle").textContent=titles[name][0]; $("pageSubtitle").textContent=titles[name][1];
  if(name==="history") renderHistory();
  if(name==="models") renderModels();
  if(name==="settings") syncSegmented(true);
  document.querySelectorAll(".nav-menu .nav-item").forEach(v=>v.classList.toggle("active",v.dataset.view===name));
  closeNavMenu();
}
function renderWelcome() {
  $("welcome").style.display = state.history.length ? "none" : "block";
  $("messages").innerHTML = "";
  state.history.forEach((m,i)=>appendMessage(m.role,m.content||"",m,i,false));
  $("chatScroll").scrollTop=$("chatScroll").scrollHeight;
}
function appendMessage(role, content, data={}, index=-1, live=true) {
  $("welcome").style.display="none";
  const wrap=document.createElement("div"); wrap.className=`message ${role}`;
  const avatar=document.createElement("div"); avatar.className="message-avatar"; avatar.textContent=role==="user"?tr("Я"):"K";
  const main=document.createElement("div"); main.className="message-main";
  const body=document.createElement("div"); body.className="message-content"; body.dataset.raw=content||""; body.innerHTML=role==="assistant"?markdown(content):safe(content).replace(/\n/g,"<br>");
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
    const copy=document.createElement("button");copy.textContent=tr("Копировать");copy.onclick=async()=>{const text=(body.dataset.raw||body.innerText||content||"").trim();if(await copyViaApi(text))toast(tr("Скопировано"));else toast(tr("Не удалось скопировать"))};
    const speak=document.createElement("button");speak.textContent=tr("Озвучить");speak.onclick=()=>speakText((body.dataset.raw||body.innerText||content||"").trim(),speak);
    const regen=document.createElement("button");regen.textContent=tr("Повторить");regen.onclick=(e)=>{e.stopPropagation();openRegenMenu(regen,index)};
    actions.append(copy,speak,regen);
  } else {
    const more=document.createElement("button");more.type="button";more.className="msg-dots";more.textContent="•••";
    more.setAttribute("aria-label",tr("Действия"));more.setAttribute("aria-haspopup","menu");
    more.dataset.tip=tr("Действия");more.dataset.tipAlways="";more.dataset.tipPos="top";
    more.onclick=e=>{e.stopPropagation();openMessageMenu(more,index)};
    actions.append(more);
  }
  main.append(actions); wrap.append(avatar,main); $("messages").append(wrap);
  if(live) stickChatToBottom(false);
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
  if(index<state.history.length-1){
    const ok=await uiConfirm({title:tr("Изменить сообщение?"),message:tr("Сообщения после него будут удалены, когда вы отправите изменённый текст."),confirmText:tr("Изменить")});
    if(!ok)return;
  }
  /* (9) the pictures and files of the message stay attached while it is being edited */
  state.attachments.forEach(a=>{if(a.preview&&a.preview.startsWith("blob:"))URL.revokeObjectURL(a.preview)});
  state.attachments=attachmentsFromMessage(m);renderAttachments();
  $("promptInput").value=m.content||"";autoGrow();saveDraft();
  state.history=state.history.slice(0,index);renderWelcome();$("promptInput").focus();
}
const DEFAULT_MODEL_NAME="Tema Q R7.0";
function modelChoices(){return state.models.filter(m=>m.installed)}
function defaultModelId(){const pool=modelChoices();const d=pool.find(m=>m.name===DEFAULT_MODEL_NAME);return d?d.id:(pool[0]?pool[0].id:"")}
/* put a chat's own model into the picker; if it is gone (deleted) or unknown, fall back to the default one */
function setModelSelect(id){const select=$("modelSelect");const ok=id&&[...select.options].some(o=>o.value===id);select.value=ok?id:defaultModelId()}
function syncModelSelect() {
  const select=$("modelSelect"); const previous=select.value;
  const picker=$("modelPicker"),choices=modelChoices();
  let empty=picker.querySelector(".model-empty-state");
  if(!choices.length){
    select.innerHTML="";
    if(!empty){empty=document.createElement("div");empty.className="model-empty-state";picker.append(empty)}
    const link=document.createElement("a");link.href="#";link.className="link-sweep";link.textContent=tr("Модели");
    link.onclick=e=>{e.preventDefault();setView("models")};
    empty.replaceChildren(document.createTextNode(tr("Нет моделей — откройте «")),link,document.createTextNode(lang==="en"?"”":"»"));
    const custom=select.closest(".cselect");if(custom)custom.hidden=true;
    return;
  }
  if(empty)empty.remove();
  const custom=select.closest(".cselect");if(custom)custom.hidden=false;
  select.innerHTML="";
  choices.forEach(m=>{const o=document.createElement("option");o.value=m.id;o.textContent=m.name;select.append(o)});
  select.value=choices.some(m=>m.id===previous)?previous:defaultModelId();
}
function renderModels() {
  const grid=$("modelGrid");grid.innerHTML="";
  if(!state.models.length){
    const info=state.bootstrap?.model_catalog||{};
    grid.innerHTML=`<div class="empty-state">${tr("Модели не найдены.")}<br><br>${safe(info.error||tr("Проверьте наличие models.json рядом с main.py."))}<br><small>${tr("Путь каталога: {path}",{path:safe(info.path||tr("не определён"))})}</small></div>`;
    return;
  }
  state.models.forEach(m=>{
    const card=document.createElement("article");card.className="model-card";
    card.innerHTML=`<h3>${safe(m.name)} <span class="model-tag">${safe(m.category||"Ollama")}</span></h3><p>${safe(m.description||tr("Локальная языковая модель."))}</p><div class="model-meta">${safe(m.size||"—")} · ${safe(m.memory||"")}${m.vision?" · Vision":""}</div><div class="model-card-actions"><button class="${m.installed?'secondary-button':'primary-button'}" data-action="${m.installed?'delete':'pull'}">${m.installed?tr('Удалить'):tr('Установить')}</button><span class="progress-label" id="status-${safe(m.id)}">${m.installed?tr('Установлена'):''}</span></div><div class="progress"><i id="progress-${safe(m.id)}"></i></div>`;
    card.querySelector("button").onclick=async()=>{
      if(m.installed){
        if(!await uiConfirm({title:tr("Удалить модель?"),message:tr("{name} будет удалена с компьютера.",{name:m.name}),confirmText:tr("Удалить"),danger:true}))return;
        try{const r=await api().delete_model(m.id);if(!r||!r.ok)toast((r&&r.error)||tr("Не удалось выполнить действие: {e}",{e:tr("Удаление модели")}));else{state.models=r.models;syncModelSelect();renderModels();toast(tr("Модель удалена"))}}
        catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
      }else await pullModelFlow(m.id);
    };
    grid.append(card);
  });
}
function renderSidebarChats() {
  const list=$("sidebarChatList");
  if(!list) return;
  const chats=[...state.chats].sort((a,b)=>(b.updated||0)-(a.updated||0));
  $("sidebarChatCount").textContent=String(chats.length);
  list.innerHTML="";
  if(!chats.length){const e=document.createElement("div");e.className="sidebar-empty";e.textContent=tr("Здесь появятся ваши разговоры");list.append(e);return;}
  chats.slice(0,SIDEBAR_CHAT_LIMIT).forEach(chat=>{
    const name=chat.title||tr("Новый чат");
    const row=document.createElement("div");row.className="sidebar-chat-row";
    const item=document.createElement("button");
    item.className="sidebar-chat"+(chat.id===state.chatId?" active":"");
    item.type="button";item.dataset.tip=name;item.dataset.tipAlways="";item.dataset.tipOverflow="";
    const title=document.createElement("span");title.className="sidebar-chat-title";title.textContent=name;
    const count=document.createElement("small");count.textContent=String((chat.messages||[]).length);
    item.append(title,count);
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
  if(menu) menu.hidden=true;
  if(toggle) toggle.setAttribute("aria-expanded","false");
}
function toggleNavMenu(){
  const menu=$("navMenu"),toggle=$("navMenuToggle");
  if(!menu||!toggle)return;
  menu.hidden=!menu.hidden;
  toggle.setAttribute("aria-expanded",String(!menu.hidden));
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
    item.querySelector('[data-act="export"]').onclick=async()=>{try{const r=await api().export_chat(chat.id);if(r&&r.ok)downloadText(r.text,(r.filename||"chat")+".md");else toast((r&&r.error)||tr("Не удалось выполнить действие: {e}",{e:"export"}))}catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}};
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
function openChat(chat){
  if(state.sendPending)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  saveDraft();
  stashAttachments();
  state.chatId=chat.id;state.attachments=state.attachmentDrafts.get(chat.id)||[];state.attachmentDrafts.delete(chat.id);
  state.history=JSON.parse(JSON.stringify(chat.messages||[]));setModelSelect(chat.model);renderWelcome();renderAttachments();
  restoreDraft(chat.id);
  restoreLiveBubble();setSendState(viewingGeneration());
  renderSidebarChats();setView("chat");
}
function newChat(){
  if(state.sendPending)return;
  if(state.fileReadPending){toast(tr("Дождитесь обработки вложений."));return}
  saveDraft();
  stashAttachments();
  state.chatId=null;state.attachments=state.attachmentDrafts.get("new")||[];state.attachmentDrafts.delete("new");
  state.history=[];renderAttachments();setModelSelect(defaultModelId());renderWelcome();
  restoreDraft(null);
  restoreLiveBubble();setSendState(viewingGeneration());
  renderSidebarChats();setView("chat");
}
function renderAttachments(){
  const box=$("attachments");box.innerHTML="";
  state.attachments.forEach((a,i)=>{
    const chip=document.createElement("div");chip.className="attachment-chip "+(a.preview?"is-image":"is-file");chip.title=a.name;
    if(a.preview){const img=document.createElement("img");img.src=a.preview;img.alt=a.name;chip.append(img)}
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
  openFloating(anchor,menu,{onClose:()=>anchor.setAttribute("aria-expanded","false")});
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
  const promptValue=$("promptInput").value,draftOwner=state.chatId;
  const text=promptValue.trim();if(!text&&!state.attachments.length)return;
  const model=$("modelSelect").value;if(!model){toast(tr("Сначала установите или выберите модель."));setView("models");return}
  state.sendPending=true;state.earlyEvents=[];
  const attach=state.attachments;state.attachmentDrafts.delete(draftOwner||"new");state.attachments=[];state.pendingAttachments=attach;renderAttachments();
  let r=null,failure="";
  try{
    r=await api().send_message({model,content:text,attachments:attach.map(({name,kind,data,text})=>({name,kind,data,text})),history:state.history,chat_id:state.chatId});
  }catch(e){failure=(e&&e.message)||String(e)}
  if(!r||!r.ok){
    /* both a negative answer and an exception bring the files back (together with anything attached meanwhile) */
    state.sendPending=false;state.pendingAttachments=[];state.earlyEvents=[];
    state.attachments=attach.concat(state.attachments);renderAttachments();
    toast((r&&r.error)||failure||tr("Не удалось отправить сообщение."));
    return;
  }
  state.pendingAttachments=[];attach.forEach(a=>{if(a.preview)URL.revokeObjectURL(a.preview)});
  state.taskId=r.task_id;state.chatId=r.chat_id||state.chatId;state.genChatId=state.chatId;state.generating=true;state.liveRaw="";
  state.lastUserText=text;
  try{localStorage.removeItem(draftKey(draftOwner))}catch(e){}
  if($("promptInput").value===promptValue){$("promptInput").value="";saveDraft()}else saveDraft();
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
  {id:"creative",label:"Креативнее",hint:"Перепиши ответ креативнее: смелее, оригинальнее, с нестандартными идеями."},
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
  if(typeof menuKeys==="function")menuKeys(menu);
  openFloating(anchor,menu,{side:"top"});
}

async function regenerate(index, styleHint) {
  if(state.sendPending)return;
  if(state.generating){toast(tr("Идёт генерация. Дождитесь её завершения."));return}
  const assistant=state.history[index];if(!assistant||assistant.role!=="assistant")return;
  const history=state.history.slice(0,index);
  const lastUser=[...history].reverse().find(m=>m.role==="user");if(!lastUser)return;
  const hint=styleHint||REGEN_MENU[0].hint;
  const modelHistory=[...history,{role:"user",content:hint}];
  state.sendPending=true;state.earlyEvents=[];
  let r=null,failure="";
  try{
    r=await api().send_message({
      model:$("modelSelect").value,
      content:hint,
      attachments:[],
      history:modelHistory.slice(0,-1),
      chat_id:state.chatId
    });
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

function chatNearBottom(threshold=120){
  const el=$("chatScroll");
  if(!el)return true;
  return (el.scrollHeight-el.scrollTop-el.clientHeight)<=threshold;
}
function stickChatToBottom(force=false){
  const el=$("chatScroll");
  if(!el)return;
  if(force||chatNearBottom())el.scrollTop=el.scrollHeight;
}
function handleChatEvent(type,detail) {
  if(!detail)return;
  if(state.sendPending){state.earlyEvents.push([type,detail]);return}
  if(detail.task_id!==state.taskId)return;
  /* the screen is touched only while the generating chat is the one on screen; the data itself is kept in state */
  const live=viewingGeneration()&&state.liveBody&&state.liveBody.isConnected;
  if(type==="chat_chunk"){
    state.liveRaw=(state.liveRaw||"")+detail.text;
    if(live){state.liveBody.dataset.raw=state.liveRaw;state.liveBody.innerHTML=markdown(state.liveRaw);stickChatToBottom(false)}
  }
  if(type==="chat_stage"&&live&&!state.liveRaw){state.liveBody.innerHTML=`<span class="typing">${safe(trb(detail.stage))}…</span>`}
  if(type==="chat_done"){
    const viewing=viewingGeneration();
    const answer=detail.answer||state.liveRaw||"";
    const body=live?state.liveBody:null;
    if(body){body.dataset.raw=answer;if(answer)body.innerHTML=markdown(answer)}
    state.taskId=null;state.generating=false;state.genChatId=null;state.liveRaw="";state.liveBody=null;state.liveWrap=null;
    if(detail.chat_deleted){
      /* the chat was deleted while the model was answering: nothing was saved */
      if(viewing){state.chatId=null;state.history=[];renderWelcome()}
    }else{
      if(detail.chat_id&&viewing)state.chatId=detail.chat_id;
      if(viewing){
        if(body)body.innerHTML=markdown(answer);
        state.history.push({role:"assistant",content:answer});state.lastAnswer=answer;
        if(detail.speed)$("contextInfo").textContent=tr("{n} ток/с",{n:detail.speed.toFixed(1)});
        if(detail.context_tokens)$("contextInfo").textContent+=tr(" · контекст ~{n} токенов",{n:detail.context_tokens.toLocaleString(lang==="en"?"en-US":"ru-RU")});
      }
      if(detail.save_error)toast(tr("Ответ получен, но не сохранён: {e}",{e:detail.save_error}));
    }
    setSendState(false);if(viewing)stickChatToBottom(false);renderSidebarChats();
  }
  if(type==="chat_error"){
    const body=live?state.liveBody:null;
    state.taskId=null;state.generating=false;state.genChatId=null;state.liveRaw="";state.liveBody=null;state.liveWrap=null;
    if(body)body.innerHTML=`<p class="error-text">${safe(tr("Ошибка: {e}",{e:trb(detail.error)}))}</p>`;
    setSendState(false);toast(detail.error);
  }
}
function autoGrow(){const t=$("promptInput");t.style.height="auto";t.style.height=Math.min(t.scrollHeight,160)+"px"}
async function refreshMetrics(){
  if(!monitoringOn())return;
  try{
    const m=await api().get_metrics();
    const enabled=state.settings.metrics||["cpu_load","gpu_load","ram"];
    const map=[["cpu_load","metricCpu","barCpu"],["gpu_load","metricGpu","barGpu"],["ram","metricRam","barRam"]];
    map.forEach(([k,label,bar])=>{
      const el=$(label); if(!el)return;
      const val=m[k]||"—";
      el.textContent=val;
      const barEl=$(bar); if(barEl)barEl.style.width=`${Math.max(0,Math.min(100,parseFloat(val)||0))}%`;
      const card=el.closest(".metric-card");
      if(card)card.style.display=enabled.includes(k)?"":"none";
    });
  }catch(e){}
}
function applyTheme(theme){document.body.classList.toggle("light",theme==="light");$("settingTheme").value=theme;syncSegmented()}
async function setSetting(key,value){
  state.settings[key]=value;
  try{const r=await api().update_setting(key,value);if(!r||!r.ok)throw new Error((r&&r.error)||"storage error");return true}
  catch(e){toast(tr("Не удалось сохранить настройку: {e}",{e:e.message||String(e)}));return false}
}
function setupSettings(){
  const s=state.settings;applyTheme(s.theme||"dark");
  $("settingKeep").value=s.keep_alive||"5 минут (по умолчанию)";
  const savedContext=s.num_ctx_label||"Авто (по умолчанию)";
  const validContexts=[...$("settingContext").options].map(o=>o.value);
  $("settingContext").value=validContexts.includes(savedContext)?savedContext:"Авто (по умолчанию)";
  if($("settingContext").value!==savedContext)setSetting("num_ctx_label",$("settingContext").value);
  $("settingLanguage").value=s.language||"ru";$("settingCreativity").value=s.creativity||"Сбалансированно";syncSegmented();
  $("settingVoiceQuality").value=s.voice_quality||"Точнее (small, около 470 МБ)";
  const voiceLang=["Русский","English"].includes(s.voice_lang)?s.voice_lang:"Русский";
  $("settingVoiceLang").value=voiceLang;
  if(s.voice_lang!==voiceLang)setSetting("voice_lang",voiceLang);
  $("settingAutoUpdates").checked=s.check_updates!==false;
  $("settingTtsVoice").innerHTML="";(state.bootstrap.tts.voices||[]).forEach(v=>{const o=document.createElement("option");o.value=v;o.textContent=v;$("settingTtsVoice").append(o)});
  $("settingTtsVoice").value=state.bootstrap.tts.voice;
  document.querySelectorAll("[data-metric]").forEach(c=>c.checked=(s.metrics||["cpu_load","gpu_load","ram"]).includes(c.dataset.metric));
  $("appVersion").textContent=state.bootstrap.app.version;
  updateVoiceReadyText();
}
let currentAudio=null;
let speakBtnActive=null;
let speakTaskId=null;
function setSpeakBtnLabel(btn, stopping){
  if(!btn)return;
  btn.textContent=stopping?tr("Остановить"):tr("Озвучить");
  btn.classList.toggle("is-speaking",!!stopping);
}
function resetAllSpeakButtons(){
  document.querySelectorAll(".message-actions button.is-speaking").forEach(b=>setSpeakBtnLabel(b,false));
  speakBtnActive=null;
}
async function stopSpeak(){
  try{if(currentAudio){currentAudio.pause();currentAudio.src="";currentAudio=null}}catch(e){}
  try{if(api()&&api().stop_speak)await api().stop_speak()}catch(e){}
  speakTaskId=null;resetAllSpeakButtons();
}
function playSpeakAudio(b64){
  try{
    currentAudio=new Audio("data:audio/wav;base64,"+b64);
    currentAudio.onended=()=>{currentAudio=null;speakTaskId=null;resetAllSpeakButtons()};
    currentAudio.onerror=()=>{currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))};
    currentAudio.play().catch(()=>{currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))});
  }catch(e){currentAudio=null;speakTaskId=null;resetAllSpeakButtons();toast(tr("Не удалось воспроизвести звук."))}
}
async function speakText(text, btn){
  if(btn && speakBtnActive===btn && (currentAudio||speakTaskId)){await stopSpeak();return}
  text=String(text||"").trim();
  // Ignore placeholder while the model is still generating
  if(!text || text==="Думаю…" || text==="Thinking…" || text==="Думаю" || text==="Thinking"){
    toast(tr("Сначала дождитесь полного ответа"));
    return;
  }
  await stopSpeak();
  if(btn){speakBtnActive=btn;setSpeakBtnLabel(btn,true)}
  toast(tr("Готовлю озвучивание…"));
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
window.addEventListener("tts_stopped",()=>{try{if(currentAudio){currentAudio.pause();currentAudio=null}}catch(e){}speakTaskId=null;resetAllSpeakButtons()});
window.addEventListener("tts_audio",e=>{
  const d=e.detail||{};
  if(speakTaskId && d.task_id && d.task_id!==speakTaskId)return;
  if(d.audio)playSpeakAudio(d.audio);
});
window.addEventListener("tts_error",e=>{
  const d=e.detail||{};
  if(speakTaskId && d.task_id && d.task_id!==speakTaskId)return;
  speakTaskId=null;resetAllSpeakButtons();
  toast((d&&d.error)||tr("Не удалось озвучить"));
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
    await setSetting("mic_consent",true);
  }
  state.micStarting=true;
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
  const chunks=state.voiceChunks,rate=state.voiceRate||WHISPER_RATE;
  state.voiceChunks=[];state.voiceSamples=0;state.voiceLimitHit=false;
  const defaultNote=tr("Enter — отправить · Shift + Enter — новая строка");
  try{
    await releaseMic();
    const length=chunks.reduce((a,c)=>a+c.length,0);
    if(!length){toast(tr("Запись пустая."));return}
    state.transcribing=true;$("voiceNote").textContent=tr("Распознаю речь локально…");
    let samples=new Float32Array(length);let off=0;chunks.forEach(c=>{samples.set(c,off);off+=c.length});
    samples=resampleAudio(samples,rate,WHISPER_RATE);
    const r=await api().transcribe_audio(arrayBufferToBase64(encodeWav(samples,WHISPER_RATE)));
    if(r&&r.ok){$("promptInput").value=[$("promptInput").value.trim(),r.text].filter(Boolean).join(" ");autoGrow();saveDraft();$("promptInput").focus()}
    else toast((r&&r.error)||tr("Не удалось распознать речь."));
  }catch(e){
    toast(tr("Не удалось распознать речь: {e}",{e:(e&&e.message)||String(e)}));
  }finally{
    await releaseMic();
    state.transcribing=false;state.micStopping=false;$("voiceNote").textContent=defaultNote;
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
    if(tipTarget!==el)return;
    const text=el.dataset.tip||el.textContent.trim();
    if(!text)return;
    tipEl.textContent=text;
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
  const head=document.createElement("div");head.className="popup-head";
  const ht=document.createElement("span");ht.textContent=tr("Ваши чаты");
  const hc=document.createElement("b");hc.textContent=String(chats.length);
  head.append(ht,hc);menu.append(head);
  const list=document.createElement("div");list.className="popup-list";
  if(!chats.length){const e=document.createElement("div");e.className="popup-empty";e.textContent=tr("Здесь появятся ваши разговоры");list.append(e)}
  chats.slice(0,SIDEBAR_CHAT_LIMIT).forEach(chat=>{
    const b=document.createElement("button");b.type="button";b.setAttribute("role","menuitem");
    b.className="float-item"+(chat.id===state.chatId?" selected":"");
    const sp=document.createElement("span");sp.textContent=chat.title||tr("Новый чат");b.dataset.tip=chat.title||tr("Новый чат");b.dataset.tipAlways="";b.dataset.tipOverflow="";b.append(sp);
    b.onclick=()=>{closeFloating();openChat(chat)};
    list.append(b);
  });
  if(chats.length>SIDEBAR_CHAT_LIMIT){
    const b=document.createElement("button");b.type="button";b.className="float-item";b.textContent=tr("Открыть всю историю");b.onclick=()=>{closeFloating();setView("history")};list.append(b);
  }
  menu.append(list);menuKeys(menu);
  openFloating(anchor,menu,{side:"right"});
  const first=menu.querySelector(".float-item.selected")||menu.querySelector(".float-item");
  if(first)first.focus({preventScroll:true});
}

let metricsTimer=null;
function monitoringOn(){return state.settings.monitoring===true}
function applyMonitoring(){
  const on=monitoringOn();
  $("monitorSection").hidden=!on;
  $("settingMonitoring").checked=on;
  $("metricOptions").classList.toggle("is-disabled",!on);
  document.querySelectorAll("[data-metric]").forEach(c=>c.disabled=!on);
  clearInterval(metricsTimer);metricsTimer=null;
  if(on){refreshMetrics();metricsTimer=setInterval(refreshMetrics,500)}
}
function syncSegmented(instant=false){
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
function showSettingsTab(name){
  document.querySelectorAll(".settings-tab").forEach(t=>t.classList.toggle("active",t.dataset.tab===name));
  document.querySelectorAll(".settings-panel").forEach(p=>p.classList.toggle("active",p.id==="settings-"+name));
  syncSegmented(true);
}
async function init(){
  try{
    if(!api()){toast(tr("Не найден Python bridge. Запускайте приложение через main.py."));return}
    state.bootstrap=await api().bootstrap();state.settings=state.bootstrap.settings||{};state.chats=state.bootstrap.chats||[];state.models=state.bootstrap.models||[];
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
    if(!state.bootstrap.ollama.installed){toast(tr("Ollama не установлена. Её можно установить со страницы моделей."));}
    applyMonitoring();
    refreshStartupData();
  }catch(e){console.error("Kernel AI startup:",e);toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
  finally{document.body.classList.remove("booting")}
}
window.addEventListener("chat_chunk",e=>handleChatEvent("chat_chunk",e.detail));
window.addEventListener("chat_stage",e=>handleChatEvent("chat_stage",e.detail));
window.addEventListener("chat_done",e=>handleChatEvent("chat_done",e.detail));
window.addEventListener("chat_error",e=>handleChatEvent("chat_error",e.detail));
window.addEventListener("history_changed",e=>{state.startupChatsUpdated=true;state.chats=e.detail||[];if(state.chatId&&!state.generating){const c=state.chats.find(x=>x.id===state.chatId);if(c)state.history=JSON.parse(JSON.stringify(c.messages||[]))}renderHistory();renderSidebarChats()});
window.addEventListener("model_progress",e=>{
  const d=e.detail;const p=$("progress-"+CSS.escape(d.id));const s=$("status-"+CSS.escape(d.id));
  if(p&&d.progress!==null)p.style.width=(d.progress*100)+"%";
  if(s)s.textContent=trb(d.text)||"";
  const m=state.models.find(x=>x.id===d.id);const name=m?m.name:d.id;
  taskSet("model:"+d.id,{title:()=>tr("Загрузка модели {name}",{name}),doneTitle:()=>tr("Модель {name} установлена",{name}),progress:typeof d.progress==="number"?d.progress:null,state:"run"});
});
window.addEventListener("model_operation_done",e=>{
  const d=e.detail;state.models=d.models||[];syncModelSelect();renderModels();
  [...tasks.keys()].filter(k=>k.startsWith("model:")&&(!d.id||k==="model:"+d.id)).forEach(k=>taskEnd(k,!!d.ok));
  if(!d.ok)toast(trb(d.error)||tr("Ошибка модели"));
});
window.addEventListener("voice_install_status",e=>{
  const raw=(e.detail&&e.detail.text)||"";const m=raw.match(/(\d{1,3})\s*%/);
  const label=raw.replace(/[:\s]*\d{1,3}\s*%/,"").trim();
  taskSet("whisper",{title:()=>trb(label)||tr("Установка Whisper…"),doneTitle:()=>tr("Whisper установлен"),progress:m?Math.min(1,Number(m[1])/100):null,state:"run"});
});
window.addEventListener("voice_install_done",e=>{
  const d=e.detail||{};
  if(d.ok){taskEnd("whisper",true);state.bootstrap.voice.ready=true;updateVoiceReadyText();toast(tr("Whisper установлен. Нажмите микрофон ещё раз."))}
  else{taskEnd("whisper",false);toast(tr("Не удалось установить Whisper: {e}",{e:trb(d.error)||""}))}
});
window.addEventListener("tts_install_status",e=>{
  const d=e.detail||{};
  taskSet("tts",{title:()=>trb(d.text)||tr("Устанавливаю голос…"),doneTitle:()=>tr("Голос установлен"),progress:typeof d.progress==="number"?d.progress:null,state:"run"});
});
window.addEventListener("tts_install_done",e=>{
  const d=e.detail||{};
  if(d.ok){taskEnd("tts",true);const txt=state.pendingSpeak;state.pendingSpeak=null;if(txt)speakText(txt)}
  else{taskEnd("tts",false);state.pendingSpeak=null;toast(tr("Не удалось установить голос: {e}",{e:trb(d.error)||""}))}
});
window.addEventListener("setup_status",e=>{
  const text=(e.detail&&e.detail.text)||"";const prev=tasks.get("ollama");
  taskSet("ollama",{title:()=>trb(text),doneTitle:()=>tr("Ollama установлена"),progress:/Устанавлива/.test(text)?null:(prev?prev.progress:null),state:"run"});
});
window.addEventListener("setup_progress",e=>{
  const p=e.detail&&typeof e.detail.progress==="number"?e.detail.progress:null;
  const prev=tasks.get("ollama");
  taskSet("ollama",{title:prev?prev.title:()=>tr("Скачиваю Ollama…"),doneTitle:()=>tr("Ollama установлена"),progress:p>0?p:null,state:"run"});
});
window.addEventListener("setup_done",async e=>{
  const d=e.detail||{};
  if(d.ok){
    taskEnd("ollama",true);
    state.bootstrap.ollama={installed:true,running:true};
    $("installOllama").hidden=true;updateConnection();toast(tr("Ollama установлена"));
    try{state.models=await api().get_models();syncModelSelect();renderModels()}catch(_){}
  }else{taskEnd("ollama",false);toast(tr("Ошибка установки: {e}",{e:trb(d.error)||""}))}
});
document.querySelectorAll(".nav-menu .nav-item").forEach(b=>b.onclick=()=>setView(b.dataset.view));
$("navMenuToggle").onclick=toggleNavMenu;
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".profile-menu-wrap"))closeNavMenu()});
$("windowMinimize").onclick=()=>api().minimize_window();
$("windowMaximize").onclick=toggleWindowSize;
$("windowClose").onclick=async()=>{try{if(await confirmWindowClose())api().close_window()}catch(e){try{api().close_window()}catch(_){}}};
$("windowDragRegion").ondblclick=toggleWindowSize;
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

/* promptInput-paste-fallback: if browser paste is blocked, use Python clipboard */
(function(){
  const input=$("promptInput");
  if(!input)return;
  input.addEventListener("paste",async e=>{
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

$("attachButton").onclick=()=>openAttachmentMenu($("attachButton"));
$("fileInput").onchange=async e=>{
  if(state.fileReadPending){e.target.value="";toast(tr("Дождитесь обработки вложений."));return}
  const files=Array.from(e.target.files||[]);
  let used=[...state.attachments,...state.pendingAttachments].reduce((n,a)=>n+Math.floor((a.data||"").length*3/4),0);
  state.fileReadPending=1;
  try{
    for(const f of files){
      if(f.size>MAX_ATTACHMENT_BYTES){toast(tr("{name}: файл больше {size} МБ.",{name:f.name,size:MAX_ATTACHMENT_BYTES/2**20}));continue}
      if(used+f.size>MAX_TOTAL_ATTACHMENT_BYTES){toast(tr("Суммарный размер вложений не должен превышать {size} МБ.",{size:MAX_TOTAL_ATTACHMENT_BYTES/2**20}));break}
      try{state.attachments.push(await readFile(f));used+=f.size}
      catch(err){toast(tr("Не удалось прочитать файл: {e}",{e:(err&&err.message)||String(err)}))}
    }
  }finally{state.fileReadPending=0;renderAttachments();e.target.value=""}
};
document.querySelectorAll("[data-prompt]").forEach(b=>b.onclick=()=>{$("promptInput").value=b.dataset.prompt;autoGrow();saveDraft();$("promptInput").focus()});
$("historySearch").oninput=()=>{clearTimeout(historySearchTimer);historySearchTimer=setTimeout(()=>renderHistory(true),180)};
$("refreshModels").onclick=async()=>{
  const b=$("refreshModels");b.disabled=true;
  try{state.models=await api().get_models();syncModelSelect();renderModels()}
  catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}
  finally{b.disabled=false}
};
$("installOllama").onclick=()=>installOllamaFlow();
$("customPull").onclick=async()=>{const id=$("customModelName").value.trim();if(!id)return toast(tr("Введите имя модели."));await pullModelFlow(id)};
$("settingTheme").onchange=e=>{applyTheme(e.target.value);setSetting("theme",e.target.value)};
$("settingKeep").onchange=e=>setSetting("keep_alive",e.target.value);
$("settingContext").onchange=e=>setSetting("num_ctx_label",e.target.value);
$("settingCreativity").onchange=e=>setSetting("creativity",e.target.value);
$("settingVoiceQuality").onchange=e=>setSetting("voice_quality",e.target.value);
$("settingVoiceLang").onchange=e=>setSetting("voice_lang",e.target.value);
$("settingTtsVoice").onchange=e=>setSetting("tts_voice",e.target.value);
$("settingAutoUpdates").onchange=e=>setSetting("check_updates",e.target.checked);
document.querySelectorAll("[data-metric]").forEach(c=>c.onchange=()=>setSetting("metrics",[...document.querySelectorAll("[data-metric]:checked")].map(x=>x.dataset.metric)));
$("freeMemory").onclick=async()=>{try{const r=await api().free_memory();if(!r||!r.ok)throw new Error((r&&r.error)||"unknown error");toast(tr("Выгружено моделей: {n}",{n:r.count}))}catch(e){toast(tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)}))}};
$("checkUpdates").onclick=async()=>{try{const r=await api().check_updates();$("updateStatus").textContent=r.ok?(r.update?tr("Доступна версия {v}. Установка обновления пока требует отдельной проверки.",{v:r.update.version}):tr("У вас актуальная версия.")):tr("Ошибка: {e}",{e:trb(r.error)})}catch(e){$("updateStatus").textContent=tr("Не удалось выполнить действие: {e}",{e:e.message||String(e)})}};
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
document.querySelectorAll(".seg button").forEach(b=>b.onclick=()=>{const sel=$(b.parentElement.dataset.for);sel.value=b.dataset.value;sel.dispatchEvent(new Event("change"));syncSegmented()});
document.querySelectorAll(".settings-tab").forEach(t=>t.onclick=()=>showSettingsTab(t.dataset.tab));
document.querySelectorAll("select.set-select").forEach(sel=>enhanceSelect(sel));
enhanceSelect($("modelSelect"),{wrapClass:"cselect-model",btnClass:"cs-btn model-btn",menuClass:"model-menu",align:"right",pulse:true});
setupSidebarControls();
window.addEventListener("pywebviewready",()=>{
  init();
});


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
  document.addEventListener("contextmenu",async e=>{
    const sel=window.getSelection();
    const selected=(sel&&String(sel))||"";
    const inComposer=e.target.closest&&e.target.closest("#promptInput");
    const inMessage=e.target.closest&&e.target.closest(".message-content");
    if(!inComposer&&!inMessage&&!selected)return;
    e.preventDefault();
    const items=[];
    if(selected){
      items.push({label:tr("Копировать"),action:async()=>{await copyViaApi(selected)}});
    }
    if(inComposer){
      const input=$("promptInput");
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
          const start=input.selectionStart??input.value.length;
          const end=input.selectionEnd??input.value.length;
          input.focus();
          input.setRangeText(String(t),start,end,"end");
          autoGrow();saveDraft();
        }catch(err){console.error(err);toast(tr("Не удалось вставить"))}
      }});
      if(selected)items.push({label:tr("Вырезать"),action:async()=>{
        await copyViaApi(selected);
        const start=input.selectionStart,end=input.selectionEnd;
        input.setRangeText("",start,end,"end");input.focus();autoGrow();saveDraft();
      }});
      items.push({label:tr("Выделить всё"),action:()=>{input.focus();input.select()}});
    }else if(inMessage&&!selected){
      const text=inMessage.innerText||"";
      items.push({label:tr("Копировать всё"),action:async()=>{if(await copyViaApi(text))toast(tr("Скопировано"))}});
    }
    if(items.length)show(e.clientX,e.clientY,items);
  });
})();
