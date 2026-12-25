export type ThemeValues = Record<string, string | number>;
export type Spec = {
  type: string;
  initial: string | string[] | number;
  min?: number;
  max?: number;
};
import { buttonSelector } from "./Button";
const presets: Record<string, ThemeValues> = {
  dark: {},
  light: {},
  amoled: {
    bg: "#000000",
    panel: "#080808",
    card: "#101010",
    input: "#0a0a0a",
    menu: "#141414",
    line: "#303030",
    text: "#f4f4f4",
    muted: "#aaaab0",
    accent: "#bdb5ff",
    button: "#202025",
    hover: "#303038",
    active: "#474453",
    glowPower: 0,
    scroll: "#515156",
  },
  midnight: {
    bg: "#0a1022",
    panel: "#10192e",
    card: "#18233e",
    input: "#10182c",
    menu: "#192640",
    line: "#324564",
    text: "#edf2ff",
    muted: "#a0b0ce",
    accent: "#9c9bff",
    button: "#253053",
    hover: "#334570",
    active: "#474e81",
    glowColor: "#4c4488",
    glowSize: 60,
    gradA: "#777bea",
    gradB: "#477ec0",
    scroll: "#48597b",
  },
};
const names: Record<string, string> = {
  dark: "Dark",
  light: "Light",
  amoled: "AMOLED",
  midnight: "Midnight",
};
const groups: Record<string, string[]> = {};
const labels: Record<string, string> = {};
const schema: Record<string, Spec> = {};
function define(
  section: string,
  key: string,
  label: string,
  type: string,
  initial: Spec["initial"],
  min?: number,
  max?: number,
) {
  (groups[section] ||= []).push(key);
  labels[key] = label;
  schema[key] = { type, initial, min, max };
}
const palette = "Основные цвета|Palette",
  geometry = "Форма и стекло|Shape and glass",
  effects = "Свечение и тени|Glow and shadows",
  backdrop = "Фоновое изображение|Wallpaper";
const colors = {
  bg: ["Основной фон|Canvas", "#101116", "#f4f5f8"],
  panel: ["Панели|Panels", "#14161c", "#ffffff"],
  card: ["Карточки|Cards", "#171a22", "#ffffff"],
  input: ["Поля ввода|Input fields", "#11141b", "#eef0f5"],
  menu: ["Меню и окна|Menus and dialogs", "#1b1e27", "#ffffff"],
  button: ["Кнопки|Buttons", "#1b1e27", "#ffffff"],
  hover: ["При наведении|Hover", "#292d38", "#e9ebf2"],
  pressed: ["При нажатии|Pressed", "#332d4b", "#dad5f4"],
  active: ["Выбранные элементы|Selected", "#302d49", "#e8e3ff"],
  disabled: ["Недоступные кнопки|Disabled buttons", "#222630", "#e2e4eb"],
  text: ["Основной текст|Primary text", "#f2f3f6", "#252936"],
  muted: ["Второстепенный текст|Secondary text", "#9097a6", "#6d7482"],
  icon: ["Иконки|Icons", "#aab0bd", "#5d6472"],
  line: ["Контуры|Borders", "#2a2e39", "#d8dce6"],
  accent: ["Акцент|Accent", "#8b7bff", "#6858cf"],
  scroll: ["Полоса прокрутки|Scrollbar", "#525868", "#aab0bf"],
  tip: ["Подсказки|Tooltips", "#222630", "#ffffff"],
  success: ["Подключение|Connected", "#63d5a5"],
  danger: ["Ошибка|Error", "#ff777e"],
  selection: ["Выделение текста|Text selection", "#61589e"],
};
for (const [key, [label, dark, light]] of Object.entries(colors))
  define(palette, key, label, "color", [dark, light || dark]);
function range(
  section: string,
  key: string,
  label: string,
  initial: number,
  min: number,
  max: number,
) {
  define(section, key, label, "range", initial, min, max);
}
range(geometry, "radius", "Скругление, px|Corner radius, px", 12, 0, 50);
range(geometry, "width", "Толщина контура, px|Border width, px", 1, 0, 8);
define(geometry, "glassMode", "Эффект стекла|Glass effect", "choice", "on");
range(geometry, "glass", "Размытие подложки, px|Backdrop blur, px", 0, 0, 32);
define(effects, "glowMode", "Верхнее свечение|Top glow", "choice", "on");
define(effects, "glowColor", "Цвет свечения|Glow color", "color", [
  "#1d1b32",
  "#e6e2ff",
]);
define(effects, "shadow", "Цвет тени|Shadow color", "color", [
  "#00000066",
  "#28304733",
]);
define(effects, "gradA", "Начало градиента|Gradient start", "color", [
  "#9a8cff",
  "#9a8cff",
]);
define(effects, "gradB", "Конец градиента|Gradient end", "color", [
  "#5d6ef4",
  "#5d6ef4",
]);
for (const [key, label, val, max, min = 0] of [
  ["glowPower", "Интенсивность свечения, %|Glow strength, %", 100, 100],
  ["glowSize", "Размер свечения, %|Glow size, %", 36, 150],
  ["glowBlur", "Размытие свечения, px|Glow blur, px", 0, 80],
  ["glowX", "Положение свечения X, %|Glow X, %", 70, 100],
  ["glowY", "Положение свечения Y, %|Glow Y, %", 0, 100],
  ["shadowPower", "Интенсивность тени, %|Shadow strength, %", 100, 100],
  ["shadowBlur", "Размытие тени, px|Shadow blur, px", 22, 80],
  ["shadowX", "Смещение тени X, px|Shadow X, px", 0, 40, -40],
  ["shadowY", "Смещение тени Y, px|Shadow Y, px", 8, 40, -40],
  ["angle", "Угол градиента, °|Gradient angle, °", 145, 360],
  [
    "gradientPower",
    "Интенсивность градиента, %|Gradient strength, %",
    100,
    100,
  ],
] as const)
  range(effects, key, label, val, min, max);
define(backdrop, "fit", "Заполнение|Image fit", "choice", "cover");
for (const [key, label, val, max, min = 0] of [
  ["zoom", "Масштаб, %|Scale, %", 100, 300, 25],
  ["x", "Положение X, %|Position X, %", 50, 100],
  ["y", "Положение Y, %|Position Y, %", 50, 100],
  ["blur", "Размытие, px|Blur, px", 0, 50],
  ["brightness", "Яркость, %|Brightness, %", 100, 200],
  ["contrast", "Контрастность, %|Contrast, %", 100, 200],
  ["saturation", "Насыщенность, %|Saturation, %", 100, 250],
  ["dim", "Затемнение, %|Dimming, %", 0, 100],
  ["opacity", "Непрозрачность, %|Opacity, %", 100, 100],
] as const)
  range(backdrop, key, label, val, min, max);
define(backdrop, "tint", "Цветовой слой|Color overlay", "color", [
  "#00000000",
  "#00000000",
]);
define(backdrop, "area", "Область применения|Wallpaper area", "choice", "main");
define(effects, "shadowMode", "Тени|Shadows", "choice", "on");
define(palette, "focus", "Контур при фокусе|Focus border", "color", [
  "#8276db",
  "#6858cf",
]);
define(backdrop, "wallImage", "Изображение|Image", "choice", "off");
define(geometry, "frost", "Стеклянный эффект|Glass effect", "choice", "off");
range(
  geometry,
  "buttonAlpha",
  "Непрозрачность кнопок|Button opacity",
  25,
  0,
  100,
);
range(
  geometry,
  "surfaceAlpha",
  "Непрозрачность поверхностей|Surface opacity",
  60,
  0,
  100,
);
range(geometry, "fieldAlpha", "Непрозрачность полей|Field opacity", 25, 0, 100);
range(
  geometry,
  "buttonBorderAlpha",
  "Непрозрачность рамок кнопок|Button border opacity",
  35,
  0,
  100,
);
range(geometry, "frostBlur", "Размытие фона|Backdrop blur", 12, 0, 32);
range(
  geometry,
  "panelBorderAlpha",
  "Непрозрачность рамок панелей|Panel border opacity",
  35,
  0,
  100,
);
range(
  geometry,
  "hoverAlpha",
  "Заливка при наведении|Hover opacity",
  25,
  0,
  100,
);
// Code docks share the sidebar appearance but live inside the main wallpaper area.
export const codePanels = ".kc-panel,.kc-terminal";
const sidePanels = ".sidebar," + codePanels;
const targets: Record<string, string[]> = {
  buttons: ["Кнопки управления|Control buttons", buttonSelector],
  cards: [
    "Карточки|Cards",
    ".set-group,.model-card,.history-item,.history-selection,.custom-model,.task-card,.metric-card",
  ],
  panels: ["Панели|Panels", sidePanels + ",.topbar,.windowbar"],
  fields: [
    "Поля ввода|Inputs",
    "input:not([type]),input:is([type=text],[type=search],[type=number]),textarea,.cs-btn,.composer",
  ],
  menus: [
    "Меню и окна|Menus and dialogs",
    ".float-menu,.modal,.chats-popup,.toast",
  ],
  navigation: [
    "Навигация|Navigation",
    ".nav-item,.settings-tab,.sidebar-chat,.popup-chat-select",
  ],
  chatCards: [
    "Карточки в чате|Chat cards",
    ".message-file,.attachment-chip,.message-content pre",
  ],
  chatButtons: [
    "Кнопки чата|Chat buttons",
    ".composer button,.message-actions button",
  ],
  popupMenus: ["Меню|Menus", ".float-menu,.chats-popup"],
  primary: [
    "Акцентные кнопки|Accent buttons",
    ".send-button,.primary-button,.set-button.primary",
  ],
  sidebar: ["Боковая панель|Sidebar", sidePanels],
  topbar: ["Верхняя панель|Top bar", ".topbar"],
  windowbar: ["Заголовок окна|Window title bar", ".windowbar"],
  settings: ["Группы настроек|Settings groups", ".set-group"],
  models: ["Карточка модели|Model card", ".model-card"],
  history: ["Запись истории|History item", ".history-item"],
  user: [
    "Сообщения пользователя|User messages",
    ".message.user .message-content",
  ],
  assistant: [
    "Ответы ассистента|Assistant messages",
    ".message:not(.user) .message-content",
  ],
  composer: ["Ввод сообщения|Message composer", ".composer"],
  tip: ["Подсказки|Tooltips", ".tooltip"],
  modal: ["Диалоги|Dialogs", ".modal"],
  toast: ["Уведомления|Notifications", ".toast"],
  task: ["Индикатор установки|Installation card", ".task-card"],
  toggle: ["Переключатели|Switches", ".switch span"],
  meter: ["Полоски мониторинга|Monitor bars", ".meter i"],
};
// Stable element IDs also allow a single button to differ from its entire family.
export function registerButtonTargets() {
  for (const el of document.querySelectorAll<HTMLElement>("button[id]"))
    targets["id-" + el.id] = [
      el.getAttribute("aria-label") ||
        el.textContent.trim() ||
        el.title ||
        el.id,
      "#" + CSS.escape(el.id),
    ];
}
const properties = [
  "button",
  "hover",
  "pressed",
  "active",
  "disabled",
  "text",
  "line",
  "radius",
  "width",
  "glass",
  "shadow",
];
// Each property maps to the elements that actually paint it, including child icons and labels.
const parts: Record<
  string,
  {
    keys: string[];
    title: string;
    selector: string;
    overrides: Record<string, string>;
  }
> = {};
function part(
  id: string,
  title: string,
  selector: string,
  keys: string,
  overrides: Record<string, string> = {},
) {
  parts[id] = { title, selector, keys: keys.split(" "), overrides };
}
part(
  "side",
  "Фон боковой панели|Sidebar background",
  sidePanels,
  "bg glass line",
);
part(
  "newChat",
  "Кнопки боковой панели|Sidebar buttons",
  ".sidebar-action",
  "bg hover text radius",
  { text: ".new-chat" },
);
part("chats", "Список чатов|Chat list", ".sidebar-chat", "text active hover", {
  text: ".sidebar-chat-title",
});
part(
  "metrics",
  "Мониторинг системы|System monitoring",
  ".metric-card",
  "bg indicator text line",
  { indicator: ".metric-card .meter i", text: ".metric-card :is(b,span)" },
);
part(
  "bottom",
  "Нижняя панель|Bottom panel",
  ".sidebar-nav .nav-item",
  "text bg hover",
);
part("titleBar", "Заголовок окна|Window title bar", ".windowbar", "bg text", {
  text: ".windowbar-title,.window-control:not(.window-close:hover)",
});
part(
  "top",
  "Верхняя панель приложения|Application header",
  ".topbar",
  "bg glass line text",
  { text: ".topbar .crumb>span:first-child" },
);
part(
  "model",
  "Выбор модели|Model picker",
  ".model-picker .model-btn",
  "bg text hover",
);
part(
  "welcome",
  "Приветственный экран|Welcome screen",
  ".welcome",
  "text accent",
  { text: ".welcome h1", accent: ".welcome h1 em" },
);
part(
  "user",
  "Сообщения пользователя|User messages",
  ".message.user .message-content",
  "bg text line radius",
);
part(
  "reply",
  "Ответы ассистента|Assistant replies",
  ".message:not(.user) .message-content",
  "text",
);
part(
  "actions",
  "Действия под сообщениями|Message actions",
  ".message-actions button",
  "bg text hover line",
);
part(
  "files",
  "Вложения в сообщениях|Message attachments",
  ".message-file",
  "bg text line",
);
part(
  "input",
  "Поле ввода сообщения|Message composer",
  ".composer",
  "bg text line focus glass radius",
  { text: ".composer textarea" },
);
part(
  "send",
  "Кнопка отправки|Send button",
  ".composer .send-button:not(.stop)",
  "bg hover icon",
);
part(
  "tools",
  "Вложение и голосовой ввод|Attachment and microphone",
  ".composer .tool-button:not(.recording)",
  "icon hoverIcon",
);
part(
  "attach",
  "Скрепка и микрофон|Attachment and microphone",
  ".composer .tool-button:not(.recording)",
  "icon hoverIcon",
);
part(
  "mic",
  "Микрофон|Microphone",
  ".composer .mic-button:not(.recording)",
  "icon hoverIcon",
);
part(
  "settings",
  "Блоки настроек|Settings groups",
  ".settings-panel .set-group",
  "bg glass line",
  { line: ".settings-panel .set-group,.settings-panel .set-row+.set-row" },
);
part(
  "tabs",
  "Навигация по настройкам|Settings navigation",
  ".settings-tab:not(:disabled)",
  "text active hover",
  { text: ".settings-tab:not(:disabled),.settings-tab:not(:disabled) span" },
);
part(
  "buttons",
  "Кнопки настроек|Settings buttons",
  ".settings-panel .set-button:not(.danger,.ap-preset)",
  "bg text hover line",
);
part(
  "switches",
  "Переключатели настроек|Settings switches",
  ".settings-panel .switch span",
  "on off",
  {
    on: ".settings-panel .switch input:checked+span",
    off: ".settings-panel .switch input:not(:checked)+span",
  },
);
part(
  "fields",
  "Поля и списки настроек|Settings fields",
  ".settings-panel :is(.cs-btn,input[type=text],input[type=number],textarea,.ap-code)",
  "bg text line focus",
);
part("tip", "Всплывающие подсказки|Tooltips", ".tooltip", "bg text", {
  text: ".tooltip,.tooltip :is(.tip-title,.tip-sub)",
});
part(
  "menus",
  "Выпадающие и контекстные меню|Dropdown and context menus",
  ".float-menu,.chats-popup",
  "bg text hover line",
  {
    text: ".float-item,.popup-chat-select",
    hover: ".float-item,.popup-chat-select",
  },
);
part("modal", "Диалоговые окна|Dialogs", ".modal", "bg text line", {
  text: ".modal h3,.modal p",
});
const sectionParts: Record<string, string[]> = {
  sidebar: ["side", "newChat", "chats", "metrics", "bottom"],
  top: ["top"],
  settings: ["settings", "tabs", "buttons", "switches", "fields"],
  menus: ["tip", "menus", "modal"],
};
part(
  "connection",
  "Статус подключения|Connection status",
  ".connection",
  "connected disconnected",
  {
    connected: ".connection i.online",
    disconnected: ".connection i:not(.online)",
  },
);
sectionParts.sidebar.splice(-1, 0, "connection");
const regions: Record<string, string[]> = {
  sidebar: [
    "Общее оформление боковой панели|Sidebar appearance",
    sidePanels,
    ".metric-card,.new-chat,.nav-item",
  ],
  top: [
    "Общее оформление верхней панели|Header appearance",
    ".windowbar,.topbar",
    ".model-btn",
  ],
  chat: [
    "Общее оформление чата|Chat appearance",
    "#view-chat,.kc-body",
    ".composer,.message.user .message-content",
  ],
  settings: [
    "Общее оформление настроек|Settings appearance",
    "#view-settings",
    ".set-group",
  ],
};
for (const [id, [title, selector]] of Object.entries(regions)) {
  part("region" + id, title, selector, "text muted accent surface line");
  sectionParts[id]?.unshift("region" + id);
}
const localTypes: Record<string, string> = {
  connected: "success",
  disconnected: "danger",
  surface: "card",
  bg: "button",
  indicator: "accent",
  icon: "icon",
  hoverIcon: "icon",
  on: "accent",
  off: "button",
};
const localLabels: Record<string, string> = {
  surface: "Цвет поверхностей|Surface color",
  connected: "Ollama подключена|Ollama connected",
  disconnected: "Ollama отключена|Ollama disconnected",
  bg: "Цвет фона|Background color",
  text: "Цвет текста|Text color",
  icon: "Цвет иконок|Icon color",
  hover: "Фон при наведении|Hover background",
  hoverIcon: "Иконки при наведении|Hover icon color",
  active: "Фон выбранного элемента|Selected background",
  on: "Включён|On",
  off: "Выключен|Off",
  indicator: "Индикаторы нагрузки|Load indicators",
  accent: "Акцент заголовка|Title accent",
  muted: "Цвет описания|Description color",
  line: "Цвет рамки|Border color",
  glass: "Размытие фона|Background blur",
  radius: "Скругление углов|Corner radius",
  focus: "Рамка при фокусе|Focus border",
};
const cssProps: Record<string, string> = {
  connected: "background",
  disconnected: "background",
  surface: "background",
  bg: "background",
  text: "color",
  icon: "color",
  hover: "background",
  active: "background",
  on: "background",
  off: "background",
  indicator: "background",
  accent: "color",
  muted: "color",
  hoverIcon: "color",
  line: "border-color",
  focus: "border-color",
  glass: "backdrop-filter",
  radius: "border-radius",
};

export {
  colors,
  cssProps,
  labels,
  localLabels,
  localTypes,
  names,
  palette,
  part,
  parts,
  presets,
  properties,
  range,
  regions,
  schema,
  sectionParts,
  targets,
};
