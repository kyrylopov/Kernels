/* The same editor and portable theme format are used by both application builds. */
const appearance = (() => {
  "use strict";
  const panel = document.getElementById("settings-appearance");
  const main = document.querySelector(".main");
  const layer = document.createElement("div");
  layer.className = "appearance-backdrop";
  layer.setAttribute("aria-hidden","true");
  layer.innerHTML = '<div class="appearance-photo"></div><div class="appearance-tint"></div><div class="appearance-glow"></div>';
  main.prepend(layer);
  const [photo,tint,glow] = layer.children;
  const wallpaper=document.createElement("div");wallpaper.className="ap-wallpaper";wallpaper.setAttribute("aria-hidden","true");wallpaper.append(photo,tint);
  const sheet = document.createElement("style");
  document.head.append(sheet);
  const l = pair => pair.split("|")[document.documentElement.lang === "en" ? 1 : 0] || pair.split("|")[0];
  const dict = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const own = (obj,key) => Object.hasOwn(obj,key);
  const fresh = (base="dark") => ({base,values:{},image:null});
  const copy = value => structuredClone(value);
  const presets = {
    dark:{}, light:{},
    amoled:{bg:"#000000",panel:"#080808",card:"#101010",input:"#0a0a0a",menu:"#141414",line:"#303030",text:"#f4f4f4",muted:"#aaaab0",accent:"#bdb5ff",button:"#202025",hover:"#303038",active:"#474453",glowPower:0,scroll:"#515156"},
    midnight:{bg:"#0a1022",panel:"#10192e",card:"#18233e",input:"#10182c",menu:"#192640",line:"#324564",text:"#edf2ff",muted:"#a0b0ce",accent:"#9c9bff",button:"#253053",hover:"#334570",active:"#474e81",glowColor:"#4c4488",glowSize:60,gradA:"#777bea",gradB:"#477ec0",scroll:"#48597b"}
  };
  const names = {dark:"Dark",light:"Light",amoled:"AMOLED",midnight:"Midnight"};
  const groups = {};
  const labels = {};
  const schema = {};
  function define(section,key,label,type,initial,min,max) {
    (groups[section] ||= []).push(key);
    labels[key]=label;
    schema[key]={type,initial,min,max};
  }
  const palette="Основные цвета|Palette", geometry="Форма и стекло|Shape and glass", effects="Свечение и тени|Glow and shadows", backdrop="Фоновое изображение|Wallpaper";
  const colors={
    bg:["Основной фон|Canvas","#101116","#f4f5f8"],panel:["Панели|Panels","#14161c","#ffffff"],card:["Карточки|Cards","#171a22","#ffffff"],input:["Поля ввода|Input fields","#11141b","#eef0f5"],menu:["Меню и окна|Menus and dialogs","#1b1e27","#ffffff"],
    button:["Кнопки|Buttons","#1b1e27","#ffffff"],hover:["При наведении|Hover","#292d38","#e9ebf2"],pressed:["При нажатии|Pressed","#332d4b","#dad5f4"],active:["Выбранные элементы|Selected","#302d49","#e8e3ff"],disabled:["Недоступные кнопки|Disabled buttons","#222630","#e2e4eb"],
    text:["Основной текст|Primary text","#f2f3f6","#252936"],muted:["Второстепенный текст|Secondary text","#9097a6","#6d7482"],icon:["Иконки|Icons","#aab0bd","#5d6472"],line:["Контуры|Borders","#2a2e39","#d8dce6"],accent:["Акцент|Accent","#8b7bff","#6858cf"],scroll:["Полоса прокрутки|Scrollbar","#525868","#aab0bf"],tip:["Подсказки|Tooltips","#222630","#ffffff"],success:["Подключение|Connected","#63d5a5"],danger:["Ошибка|Error","#ff777e"],selection:["Выделение текста|Text selection","#61589e"]
  };
  for(const [key,[label,dark,light]] of Object.entries(colors)) define(palette,key,label,"color",[dark,light||dark]);
  function range(section,key,label,initial,min,max){define(section,key,label,"range",initial,min,max)}
  range(geometry,"radius","Скругление, px|Corner radius, px",12,0,50);
  range(geometry,"width","Толщина контура, px|Border width, px",1,0,8);
  define(geometry,"glassMode","Эффект стекла|Glass effect","choice","on");
  range(geometry,"glass","Размытие подложки, px|Backdrop blur, px",0,0,32);
  define(effects,"glowMode","Верхнее свечение|Top glow","choice","on");
  define(effects,"glowColor","Цвет свечения|Glow color","color",["#1d1b32","#e6e2ff"]);
  define(effects,"shadow","Цвет тени|Shadow color","color",["#00000066","#28304733"]);
  define(effects,"gradA","Начало градиента|Gradient start","color",["#9a8cff","#9a8cff"]);
  define(effects,"gradB","Конец градиента|Gradient end","color",["#5d6ef4","#5d6ef4"]);
  for(const [key,label,val,max,min=0] of [
    ["glowPower","Интенсивность свечения, %|Glow strength, %",100,100],["glowSize","Размер свечения, %|Glow size, %",36,150],
    ["glowBlur","Размытие свечения, px|Glow blur, px",0,80],["glowX","Положение свечения X, %|Glow X, %",70,100],["glowY","Положение свечения Y, %|Glow Y, %",0,100],
    ["shadowPower","Интенсивность тени, %|Shadow strength, %",100,100],["shadowBlur","Размытие тени, px|Shadow blur, px",22,80],
    ["shadowX","Смещение тени X, px|Shadow X, px",0,40,-40],["shadowY","Смещение тени Y, px|Shadow Y, px",8,40,-40],
    ["angle","Угол градиента, °|Gradient angle, °",145,360],["gradientPower","Интенсивность градиента, %|Gradient strength, %",100,100]
  ]) range(effects,key,label,val,min,max);
  define(backdrop,"fit","Заполнение|Image fit","choice","cover");
  for(const [key,label,val,max,min=0] of [
    ["zoom","Масштаб, %|Scale, %",100,300,25],["x","Положение X, %|Position X, %",50,100],["y","Положение Y, %|Position Y, %",50,100],
    ["blur","Размытие, px|Blur, px",0,50],["brightness","Яркость, %|Brightness, %",100,200],["contrast","Контрастность, %|Contrast, %",100,200],
    ["saturation","Насыщенность, %|Saturation, %",100,250],["dim","Затемнение, %|Dimming, %",0,100],["opacity","Непрозрачность, %|Opacity, %",100,100]
  ]) range(backdrop,key,label,val,min,max);
  define(backdrop,"tint","Цветовой слой|Color overlay","color",["#00000000","#00000000"]);
  define(backdrop,"area","Область применения|Wallpaper area","choice","main");
  define(effects,"shadowMode","Тени|Shadows","choice","on");
  define(palette,"focus","Контур при фокусе|Focus border","color",["#8276db","#6858cf"]);
  define(backdrop,"wallImage","Изображение|Image","choice","off");
  define(geometry,"frost","Стеклянный эффект|Glass effect","choice","off");
  range(geometry,"controlAlpha","Непрозрачность кнопок и полей|Button and field opacity",25,0,100);
  range(geometry,"surfaceAlpha","Непрозрачность поверхностей|Surface opacity",60,0,100);
  range(geometry,"frostBlur","Размытие фона|Backdrop blur",12,0,32);
  range(geometry,"borderAlpha","Непрозрачность рамок|Border opacity",35,0,100);
  range(geometry,"hoverAlpha","Заливка при наведении|Hover opacity",25,0,100);
  const targets={
    buttons:["Кнопки управления|Control buttons",".set-button,.primary-button,.secondary-button,.icon-button,.tool-button,.model-btn,.new-chat,.menu-dots,.chats-btn"], cards:["Карточки|Cards",".set-group,.model-card,.history-item,.custom-model,.task-card,.metric-card"],
    panels:["Панели|Panels",".sidebar,.topbar,.windowbar"],fields:["Поля ввода|Inputs",'input:not([type]),input:is([type=text],[type=search],[type=number]),textarea,.cs-btn,.composer'],
    menus:["Меню и окна|Menus and dialogs",".float-menu,.nav-menu,.modal,.chats-popup,.toast"],navigation:["Навигация|Navigation",".nav-item,.settings-tab,.sidebar-chat,.popup-chat-select"],
    chatCards:["Карточки в чате|Chat cards",".message-file,.attachment-chip,.message-content pre"],
    chatButtons:["Кнопки чата|Chat buttons",".composer button,.message-actions button"],
    popupMenus:["Меню|Menus",".float-menu,.nav-menu,.chats-popup"],
    primary:["Акцентные кнопки|Accent buttons",".send-button,.primary-button,.set-button.primary"],
    sidebar:["Боковая панель|Sidebar",".sidebar"],topbar:["Верхняя панель|Top bar",".topbar"],windowbar:["Заголовок окна|Window title bar",".windowbar"],
    settings:["Группы настроек|Settings groups",".set-group"],models:["Карточка модели|Model card",".model-card"],history:["Запись истории|History item",".history-item"],
    user:["Сообщения пользователя|User messages",".message.user .message-content"],assistant:["Ответы ассистента|Assistant messages",".message:not(.user) .message-content"],
    composer:["Ввод сообщения|Message composer",".composer"],tip:["Подсказки|Tooltips",".tooltip"],modal:["Диалоги|Dialogs",".modal"],toast:["Уведомления|Notifications",".toast"],
    task:["Индикатор установки|Installation card",".task-card"],toggle:["Переключатели|Switches",".switch span"],meter:["Полоски мониторинга|Monitor bars",".meter i"]
  };
  // Stable element IDs also allow a single button to differ from its entire family.
  for(const el of document.querySelectorAll("button[id]")) targets["id-"+el.id]=[el.getAttribute("aria-label")||el.textContent.trim()||el.title||el.id,"#"+CSS.escape(el.id)];
  const properties=["button","hover","pressed","active","disabled","text","line","radius","width","glass","shadow"];
  const toneList = ["0003","0004","0005","0006","0008","000a","05060ab8","05060acc","0b0c10","0d0f14","101116","111319","11141b","14161c","141720","17191f","171a22","191c24","191c27","1a1d26","1b1e26","1b1e27","1c202a","1d1b32","1d2028","1d2029","1e23302e","1e233057","1f232d","1f2430","201e2e","20232d","20232e","202633","222530","222630","232733","242735","25213a","252833","252936","252c3b","262a36","262b38","272b38","28243a","28243c","28243d","282b35","28304722","28304730","29253a","29253e","29263a","292d38","292d39","292d3a","292e3a","293348","2a2740","2a2e39","2a2e3a","2a2e3b","2c293d","2c2942","2c3040","2d3240","2f3342","302b47","302d49","303342","303441","303541","303542","332d4b","33384a","343844","343947","34394a","343f55","373c49","38326a","383d4b","39344f","3a2229","3a3459","3a3f4d","3a3f4e","3a4050","3a4258","3b4050","423d5b","443c79","454a60","454b5c","484e60","49425f","5143ad","536ff1","555078","555d6c","564a9c","586071","5ad49b","5ad49b77","5b5377","5b5492","5d4fd0","5d6472","5d6ef4","615b8d","625891","63d5a5","665da0","6759d6","687182","697181","6a62a8","6a62a833","6b7280","6d7482","6e70f3","6f2934","6f67b4","6f8cff","707889","70798a","70798b","70a0ff","7167b7","71a0ff","727b8b","737b8b","737b8c","7469ed55","7469ed66","747d90","766bc0","777f90","7869ff45","7869ff55","786bff45","798293","7a8190","7c6cf5","7c6cf560","7c6cf5aa","7d8492","7d8594","7e8594","7f8797","8172ff","8173f6","8174bd","81899a","818a9b","8276db","858d9d","8878ff","8991a1","8b7bff","8b7bff00","8b7bff13","8b7bff20","8b7bff25","8b7bff30","8b7bff40","8b7bff55","8c94a3","8d95a6","8e96a6","8e97a8","8f81ff","8f82c2","8f95a4","8f97a8","9097a6","9185ff","9298a8","929aaa","969eae","9a8aff","9a8cff","9aa2b2","9e4a55","9e94ff","9ea5b6","9eb8ff","a094ff","a0a6b3","a79aff","a89cff","a99dff","aaa0ff","aab0bd","aeb4c2","aeb5c3","b04a58","b04a5845","b2a7ff","b4bacb","b4bbc9","b5aaff","b5bbca","b6aaff","b7acff","b8aaff","b9b2ec","bdb2ff","c23b48","c5bdff","c7bcff","c8cce0","c9c1f5","c9c1ff","c9cde0","c9d3f2","cdd2de","cfc8f5","cfd3de","cfd3df","d03a46","d0d4df","d1caff","d2cced","d3d7e0","d3dcfa","d4cdf5","d5d2ee","d6d1ff","d6d9e2","d8dce6","d94350","d9d1ff","d9d3ff","d9dce5","d9dce6","dcdfea","dce0e9","ddd7fb","dedfeb","dfe1e9","dfe2ec","e08a93","e0e3eb","e2aa5e","e2aa5e55","e2aa5e66","e2e4eb","e3defe","e3e5ec","e3e5ed","e3e5ee","e4e0fa","e5505d","e5606b","e5606b20","e5e6ed","e5eaff","e6e2ff","e6e8ed","e7e3ff","e7e4ff","e7e9ef","e8e3ff","e8e4ff","e9e5ff","e9ebf2","eceef3","edf0f5","ee7680","eef0f5","eef0f6","efebff","efecff","f0edff","f0f1f5","f2f1ff","f2f3f6","f2f3f7","f3f3f6","f4f5f8","f4f5fa","f7f6ff","ff777e","ff7d86","ff7d8620","ff9aa2","ffe9ec","fff","ffffff24","ffffff2e","ffffff30","ffffff44","ffffff55"];
  // Each property maps to the elements that actually paint it, including child icons and labels.
  const parts={};
  function part(id,title,selector,keys,overrides={}){
    parts[id]={title,selector,keys:keys.split(" "),overrides};
  }
  part("side","Фон боковой панели|Sidebar background",".sidebar","bg glass line");
  part("newChat","Кнопки боковой панели|Sidebar buttons",".sidebar-action","bg hover text radius",{text:".new-chat"});
  part("chats","Список чатов|Chat list",".sidebar-chat","text active hover",{text:".sidebar-chat-title"});
  part("metrics","Мониторинг системы|System monitoring",".metric-card","bg indicator text line",{indicator:".metric-card .meter i",text:".metric-card :is(b,span)"});
  part("bottom","Нижняя панель|Bottom panel",".profile-menu-wrap","text bg hover",{text:".profile-card :is(b,small),.menu-dots",bg:".menu-dots",hover:".menu-dots"});
  part("titleBar","Заголовок окна|Window title bar",".windowbar","bg text",{text:".windowbar-title,.window-control:not(.window-close:hover)"});
  part("top","Верхняя панель приложения|Application header",".topbar","bg glass line text",{text:".topbar .crumb>span:first-child"});
  part("model","Выбор модели|Model picker",".model-picker .model-btn","bg text hover");
  part("welcome","Приветственный экран|Welcome screen",".welcome","text accent",{text:".welcome h1",accent:".welcome h1 em"});
  part("user","Сообщения пользователя|User messages",".message.user .message-content","bg text line radius");
  part("reply","Ответы ассистента|Assistant replies",".message:not(.user) .message-content","text");
  part("actions","Действия под сообщениями|Message actions",".message-actions button","bg text hover line");
  part("files","Вложения в сообщениях|Message attachments",".message-file","bg text line");
  part("input","Поле ввода сообщения|Message composer",".composer","bg text line focus glass radius",{text:".composer textarea"});
  part("send","Кнопка отправки|Send button",".composer .send-button:not(.stop)","bg hover icon");
  part("tools","Вложение и голосовой ввод|Attachment and microphone",".composer .tool-button:not(.recording)","icon hoverIcon");
  part("attach","Скрепка и микрофон|Attachment and microphone",".composer .tool-button:not(.recording)","icon hoverIcon");
  part("mic","Микрофон|Microphone",".composer .mic-button:not(.recording)","icon hoverIcon");
  part("settings","Блоки настроек|Settings groups",".settings-panel .set-group","bg glass line",{line:".settings-panel .set-group,.settings-panel .set-row+.set-row"});
  part("tabs","Навигация по настройкам|Settings navigation",".settings-tab:not(:disabled)","text active hover",{text:".settings-tab:not(:disabled),.settings-tab:not(:disabled) span"});
  part("buttons","Кнопки настроек|Settings buttons",".settings-panel .set-button:not(.danger,.ap-preset)","bg text hover line");
  part("switches","Переключатели настроек|Settings switches",".settings-panel .switch span","on off",{on:".settings-panel .switch input:checked+span",off:".settings-panel .switch input:not(:checked)+span"});
  part("fields","Поля и списки настроек|Settings fields",".settings-panel :is(.cs-btn,input[type=text],input[type=number],textarea,.ap-code)","bg text line focus");
  part("tip","Всплывающие подсказки|Tooltips",".tooltip","bg text",{text:".tooltip,.tooltip :is(.tip-title,.tip-sub)"});
  part("menus","Выпадающие и контекстные меню|Dropdown and context menus",".float-menu,.nav-menu,.chats-popup","bg text hover line",{text:".float-item,.nav-menu .nav-item,.popup-chat-select",hover:".float-item,.nav-menu .nav-item,.popup-chat-select"});
  part("modal","Диалоговые окна|Dialogs",".modal","bg text line",{text:".modal h3,.modal p"});
  const sectionParts={sidebar:["side","newChat","chats","metrics","bottom"],top:["top"],settings:["settings","tabs","buttons","switches","fields"],menus:["tip","menus","modal"]};
  part("connection","Статус подключения|Connection status",".connection","connected disconnected",{connected:".connection i.online",disconnected:".connection i:not(.online)"});
  sectionParts.sidebar.splice(-1,0,"connection");
  const regions={
    sidebar:["Общее оформление боковой панели|Sidebar appearance",".sidebar",".metric-card,.new-chat,.menu-dots"],
    top:["Общее оформление верхней панели|Header appearance",".windowbar,.topbar",".model-btn"],
    chat:["Общее оформление чата|Chat appearance","#view-chat",".composer,.message.user .message-content"],
    settings:["Общее оформление настроек|Settings appearance","#view-settings",".set-group"]
  };
  for(const [id,[title,selector]] of Object.entries(regions)){
    part("region"+id,title,selector,"text muted accent surface line");
    sectionParts[id]?.unshift("region"+id);
  }
  const localTypes={connected:"success",disconnected:"danger",surface:"card",bg:"button",indicator:"accent",icon:"icon",hoverIcon:"icon",on:"accent",off:"button"};
  const localLabels={surface:"Цвет поверхностей|Surface color",connected:"Ollama подключена|Ollama connected",disconnected:"Ollama отключена|Ollama disconnected",bg:"Цвет фона|Background color",text:"Цвет текста|Text color",icon:"Цвет иконок|Icon color",hover:"Фон при наведении|Hover background",hoverIcon:"Иконки при наведении|Hover icon color",active:"Фон выбранного элемента|Selected background",on:"Включён|On",off:"Выключен|Off",indicator:"Индикаторы нагрузки|Load indicators",accent:"Акцент заголовка|Title accent",muted:"Цвет описания|Description color",line:"Цвет рамки|Border color",glass:"Размытие фона|Background blur",radius:"Скругление углов|Corner radius",focus:"Рамка при фокусе|Focus border"};
  const cssProps={connected:"background",disconnected:"background",surface:"background",bg:"background",text:"color",icon:"color",hover:"background",active:"background",on:"background",off:"background",indicator:"background",accent:"color",muted:"color",hoverIcon:"color",line:"border-color",focus:"border-color",glass:"backdrop-filter",radius:"border-radius"};
  let studioObserver=null,studio=null,chatStage="welcome";
  const selections={};
  function regionRules(v,rule){
    for(const [id,[,scope,surfaces]] of Object.entries(regions)){
      const root=":where("+scope+",[data-region="+id+"])";
      for(const [p,vars] of Object.entries({text:["text","appearance-text"],muted:["muted","muted2","appearance-muted","st-sub"],accent:["accent","accent2","appearance-accent"],line:["line","appearance-line","st-line","menu-line"]})){
        const color=v["local.region"+id+"."+p];if(!color)continue;
        for(const name of vars)rule(root,"--"+name+":"+color);
        if(p==="text")rule(root,"color:"+color);
      }
      const base=v["local.region"+id+".text"];
      if(base){
        const labels={sidebar:".brand b,.new-chat,.sidebar-chat-title,.metric-card b,.profile-card b,.menu-dots",top:".windowbar-title,.crumb>span:first-child,.model-btn",chat:".welcome h1,.message-content,.composer textarea",settings:"h2,h3,h4,.settings-tab,.set-button"};
        rule(root+" :where("+labels[id]+")","color:"+base);
      }
      const surface=v["local.region"+id+".surface"];
      if(surface)rule(root+" :where("+surfaces+")","background-color:"+surface);
    }
  }
  function localRules(v,rule){
    if(own(draft.values,"accent")&&v.frost!=="on"){
      rule(":where(.new-chat,.composer .send-button:not(.stop),.set-button.primary,.seg-thumb)","background:"+v.accent);
    }
    for(const [id,part] of Object.entries(parts))for(const prop of part.keys){
      if(id.startsWith("region")||id==="mic")continue;
      const x=v["local."+id+"."+prop];if(x===undefined)continue;
      let selector=":is("+ (part.overrides[prop]||part.selector)+")";
      if(prop==="hover"||prop==="hoverIcon")selector+=":is(:hover,[data-demo-hover])";
      if(prop==="active")selector+=":is(.active,.selected)";
      if(prop==="focus")selector+=":focus-within";
      const property=id==="model"&&["bg","hover"].includes(prop)?"background-color":cssProps[prop];
      rule(selector,property+":"+(prop==="glass"?"blur("+x+"px)":prop==="radius"?x+"px":x));
      if(prop==="connected"||prop==="disconnected")rule(selector,"box-shadow:0 0 8px color-mix(in srgb,"+x+" 45%,transparent)");
      if(prop==="active"&&typeof x==="string"&&x.endsWith("00"))rule(selector,"font-weight:700");
      if(id==="send"&&(prop==="bg"||prop==="hover")){
        const hoverColor=v["local.send.hover"]||x;
        rule(":is(.composer .send-button:not(.stop)):is(:hover,[data-demo-hover])","box-shadow:0 0 0 1px color-mix(in srgb,"+hoverColor+" 45%,transparent)");
      }
      if(id==="side"&&prop==="bg")rule(selector,"--sidebar-surface:"+x);
      if(prop==="icon"||prop==="hoverIcon"||prop==="text"&&["newChat","buttons","actions","menus","tabs","bottom"].includes(id))rule(selector+" svg","color:"+x);
    }
  }

  Object.assign(labels,{accent:"Акцентный цвет|Accent color",text:"Цвет основного текста|Primary text",muted:"Цвет подписей и описаний|Secondary text",line:"Цвет рамок и разделителей|Borders and dividers",radius:"Скругление углов|Corner radius",bg:"Цвет основного фона|Canvas color",x:"По горизонтали|Horizontal",y:"По вертикали|Vertical",glowX:"По горизонтали|Horizontal",glowY:"По вертикали|Vertical"});
  function spec(key){
    if(own(schema,key))return schema[key];
    if((key.startsWith("mask.local.")||key.startsWith("mask.part."))&&spec(key.slice(5)))return {type:"choice",initial:"off"};
    const [scope,id,prop,...rest]=key.split(".");
    // Keep saved themes with retired welcome controls readable.
    if(key==="local.welcome.muted")return schema.muted;
    if(scope==="local"&&id==="quick"&&!rest.length&&["bg","hover","text","icon","line"].includes(prop))return schema[localTypes[prop]||prop];
    if(scope==="local"&&!rest.length&&own(parts,id)&&parts[id].keys.includes(prop))return schema[localTypes[prop]||prop];
    if(scope==="part"&&!rest.length&&(own(targets,id)||/^id-[\w-]+$/.test(id))&&properties.includes(prop))return schema[prop];
    if(scope==="tone"&&!prop&&/^(?:[a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.test(id))return {type:"color",initial:["#"+id,"#"+id]};
    return null;
  }
  function canonical(value){
    const s=String(value).trim();
    if(!/^(?:#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})|rgba?\([\d.\s,%/+-]+\))$/i.test(s)||!CSS.supports("color",s))throw Error(l("Некорректный цвет|Invalid color"));
    if(s.startsWith("#")){
      let h=s.slice(1).toLowerCase();
      if(h.length<=4)h=[...h].map(c=>c+c).join("");
      return "#"+h.padEnd(8,"f");
    }
    const el=document.createElement("span");el.style.color=s;document.body.append(el);
    const rgba=getComputedStyle(el).color.match(/[\d.]+/g).map(Number);el.remove();
    return "#"+[...rgba.slice(0,3),Math.round((rgba[3]??1)*255)].map(n=>n.toString(16).padStart(2,"0")).join("");
  }
  function computedHex(color){
    if(!color||color==="transparent")return "#00000000";
    if(color.startsWith("#")||color.startsWith("rgb"))return canonical(color);
    const ctx=document.createElement("canvas").getContext("2d");ctx.fillStyle=color;ctx.fillRect(0,0,1,1);
    return "#"+Array.from(ctx.getImageData(0,0,1,1).data,x=>x.toString(16).padStart(2,"0")).join("");
  }
  function validate(theme){
    if(!dict(theme)||typeof theme.base!=="string"||!own(presets,theme.base)||!dict(theme.values))throw Error(l("Некорректная тема|Invalid theme"));
    const out=fresh(theme.base);
    if(theme.image!=null){
      if(typeof theme.image!=="string"||!/^[a-f0-9]{64}\.(png|jpeg|webp)$/.test(theme.image))throw Error("Invalid wallpaper ID");
      out.image=theme.image;
    }
    for(const [key,v] of Object.entries(theme.values)){
      const s=spec(key);
      if(!s)throw Error("Unknown parameter: "+key);
      if(s.type==="color")out.values[key]=canonical(v);
      else if(s.type==="choice"&&(key==="area"?["main","shell","window"]:key==="fit"?["cover","contain","fill","none"]:["on","off"]).includes(v))out.values[key]=v;
      else if(s.type==="range"&&Number.isInteger(v)&&v>=s.min&&v<=s.max)out.values[key]=v;
      else throw Error(l("Недопустимое значение|Invalid value")+" ("+key+")");
    }
    // Migrate title-bar overrides only when the unified header has no explicit value.
    for(const key of Object.keys(out.values)){
      const next=key.replace(/^(mask\.)?local\.mic\./,"$1local.attach.").replace(/^local\.titleBar\./,"local.top.").replace(/^part\.windowbar\./,"part.topbar.");
      if(next!==key){if(!own(out.values,next))out.values[next]=out.values[key];delete out.values[key]}
    }
    return out;
  }
  let draft=fresh(), profiles=[], selected=null, ready=false, mounted=false, lastBase="", seenImage, undo=[], redo=[];
  let queue=Promise.resolve(), revision=0, frame=0, pendingEdit=null;
  const effective = () => ({...presets[draft.base],...draft.values});
  function value(key){
    const all=effective(),s=spec(key);
    if(own(all,key)&&!(all.frost==="on"&&all["mask."+key]==="on"))return all[key];
    if(key==="wallImage")return draft.image?"on":"off";
    if(key.startsWith("local.")){
      const [,id,p]=key.split("."),part=parts[id],selector=part.overrides[p]||part.selector;
      if(id.startsWith("region"))return value(({surface:"card"})[p]||p);
      const node=studio?.body.querySelector(selector)||document.querySelector(selector);
      if(node&&["hover","hoverIcon","active"].includes(p)){
        const marker=p==="active"?"active":null,was=marker?node.classList.contains(marker):node.hasAttribute("data-demo-hover");
        if(marker)node.classList.add(marker);else node.setAttribute("data-demo-hover","");
        const style=getComputedStyle(node),c=p==="hoverIcon"?style.color:style.backgroundColor;
        if(!was){if(marker)node.classList.remove(marker);else node.removeAttribute("data-demo-hover")}
        return computedHex(c);
      }
      if(p==="disconnected"&&!node)return "#e2aa5e";
      if(node){const css=getComputedStyle(node);
        if((p==="bg"||p==="indicator")&&css.backgroundImage.includes("gradient(")){const stop=css.backgroundImage.match(/rgba?\([^)]+\)/);if(stop)return canonical(stop[0])}if(p==="radius")return Math.round(parseFloat(css.borderTopLeftRadius)||0);if(p==="glass")return parseFloat(css.backdropFilter.match(/[\d.]+/)?.[0])||0;
        if(p==="line"&&![css.borderTopWidth,css.borderRightWidth,css.borderBottomWidth,css.borderLeftWidth].some(x=>parseFloat(x)))return "#00000000";
        if(!["hover","hoverIcon","active","focus"].includes(p)){
          const edge=["Top","Right","Bottom","Left"].find(side=>parseFloat(css["border"+side+"Width"]));
          const color=cssProps[p]==="background"?css.backgroundColor:p==="line"?css["border"+(edge||"Top")+"Color"]:css.color;
          return computedHex(color);
        }
      }
      return value(localTypes[p]||p);
    }
    if(key.startsWith("part.")){
      const [,id,p]=key.split(".");
      const sample=own(targets,id)?document.querySelector(targets[id][1]):null;
      if(sample){for(const parent of Object.keys(targets).slice(0,Object.keys(targets).indexOf(id)).reverse()){
        const inherited="part."+parent+"."+p;
        if(own(all,inherited)&&sample.matches(targets[parent][1]))return all[inherited];
      }}
      if(p==="button")return value(({cards:"card",models:"card",settings:"card",history:"card",task:"card",panels:"panel",sidebar:"panel",topbar:"panel",windowbar:"panel",fields:"input",composer:"input",menus:"menu",modal:"menu",tip:"tip",toast:"menu"})[id]||"button");
      return value(p);
    }
    const token=({text:"text",muted:"muted",accent:"accent",line:"line",bg:"bg",card:"st-card",panel:"panel",input:"st-inset"})[key];
    if(token){const paint=getComputedStyle(document.body).getPropertyValue("--"+token).trim();if(paint&&CSS.supports("color",paint))return computedHex(paint)}
    return Array.isArray(s.initial)?s.initial[Number(draft.base==="light")]:s.initial;
  }
  function inform(err){toast(String(err?.message||err))}
  let backupOriginal=false;
  function persist(candidate=null){
    const seq=++revision;
    const task=queue.then(async()=>{
      if(!candidate&&seq!==revision)return true;
      const library=profiles.map(p=>p.id===candidate?.id?candidate:p);
      if(!await api().save_appearance({version:1,draft,profiles:library,selected,backup_original:backupOriginal}))throw Error(l("Не удалось сохранить оформление|Could not save appearance"));
      backupOriginal=false;
      if(candidate){const entry=profiles.find(p=>p.id===candidate.id);if(entry)entry.theme=candidate.theme}
      return true;
    });
    queue=task.catch(e=>{inform(e);return false});return queue;
  }
  const same=(a,b)=>a.base===b.base&&a.image===b.image&&JSON.stringify(a.values)===JSON.stringify(b.values);
  function saved(){return profiles.find(p=>p.id===selected)?.theme||fresh(draft.base)}
  function remember(){
    undo.push(copy(draft));if(undo.length>60)undo.shift();redo=[];
  }
  function change(key,v,live=false){
    if(pendingEdit!==key){remember();pendingEdit=key}
    delete draft.values["mask."+key];
    if(v===undefined)delete draft.values[key];else draft.values[key]=v;
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;paint()});
    if(!live){pendingEdit=null;persist();status()}
  }
  function switchTo(theme,id){
    draft=copy(theme);selected=id;undo=[];redo=[];pendingEdit=null;
    paint();persist();render();
  }
  async function approve(title){return uiConfirm({title:l(title),message:l("Изменения текущего оформления будут заменены.|The current appearance changes will be replaced."),confirmText:l("Продолжить|Continue")})}
  async function choose(base){
    if(!ready||!own(presets,base))return;
    if(!same(draft,saved())&&!await approve("Сменить оформление?|Switch appearance?")){applyTheme(draft.base==="light"?"light":"dark");return}
    switchTo(fresh(base),null);
  }
  async function refreshPhoto(key){
    seenImage=key;photo.style.backgroundImage="";
    if(!key)return;
    try{const uri=await api().load_wallpaper(key);if(seenImage!==key)return;
      photo.style.backgroundImage='url("'+uri+'")';syncWallpaperPreview();
    }catch(e){if(seenImage===key)inform(e)}
  }
  function paint(){
    if(lastBase!==draft.base){lastBase=draft.base;applyTheme(draft.base==="light"?"light":"dark")}
    const v=effective(), rules=[], vars=[];
    if(v.frost==="on")for(const key of Object.keys(v))if(key.startsWith("mask.")&&v[key]==="on")delete v[key.slice(5)];
    if(own(draft.values,"panel")&&!own(draft.values,"card"))v.card=v.panel;
    const colorVars={bg:"bg",panel:"panel",card:"st-card panel2",input:"st-inset",menu:"menu-bg",line:"line st-line menu-line",accent:"accent accent2 blue",text:"text",muted:"muted muted2 st-sub",hover:"st-hover menu-hover",success:"green",danger:"danger"};
    for(const [k,list] of Object.entries(colorVars))if(own(v,k))for(const css of list.split(" "))vars.push("--"+css+":"+v[k]);
    for(const [k,c] of Object.entries(v))if(k.startsWith("tone."))vars.push("--tone-"+k.slice(5)+":"+c);
    for(const k of ["text","muted","accent","line","success","danger"])if(own(v,k))vars.push("--appearance-"+k+":"+v[k]);
    
    const rootSelector="body:is(body,#appearance-root):is(body,#appearance-root)";
    const prefix=rootSelector+" ";
    function rule(sel,decl){
      if(!decl)return;
      const region=sel.match(/^:where\([^)]*,\[data-region=(\w+)\]\)(.*)$/);
      const scope=prefix+sel+(region?","+rootSelector+"[data-region="+region[1]+"]"+region[2]:"");
      rules.push(scope+"{"+decl+"!important}");
    }
    const group=id=>":where("+targets[id][1]+")";
    const shapes=":where("+["buttons","cards","panels","fields","menus","navigation","user","tip"].map(id=>targets[id][1]).join(",")+")";
    const props={button:"background",text:"color",line:"border-color",radius:"border-radius",width:"border-width",glass:"backdrop-filter",shadow:"box-shadow"};
    const shade=c=>value("shadowX")+"px "+value("shadowY")+"px "+value("shadowBlur")+"px color-mix(in srgb,"+c+" "+value("shadowPower")+"%,transparent)";
    const states={hover:":hover:not(:disabled)",active:":is(:active,.active,.selected,[aria-expanded=true],[aria-pressed=true])",pressed:":active:not(:disabled)",disabled:":is(:disabled,[aria-disabled=true])"};
    function style(sel,p,x){
      if(own(states,p))rule(sel+states[p],"background:"+x);
      else rule(sel,props[p]+":"+(p==="glass"?"blur("+x+"px)":p==="radius"||p==="width"?x+"px":p==="shadow"?shade(x):x));
      if(p==="text")rules.push(prefix+sel+"{--text:"+x+";--muted:"+x+";--st-sub:"+x+";--appearance-text:"+x+";--appearance-muted:"+x+"}");
      if(p==="width"&&x>0)rule(sel,"border-style:solid");
    }
    for(const [p,id] of [["panel","panels"],["card","cards"],["input","fields"],["menu","menus"],["button","buttons"],["tip","tip"]])if(own(v,p))rule(group(id),"background-color:"+v[p]);
    if(own(v,"panel"))rule(".sidebar","--sidebar-surface:"+v.panel);
    if(presets[draft.base].card)rule(group("user"),"background-color:"+v.card);
    for(const p of ["hover","active","pressed","disabled"])if(own(v,p))style(group("buttons"),p,v[p]);
    for(const p of ["radius","width","glass"])if(own(v,p))style(shapes,p,v[p]);
    if(value("glassMode")==="off")style(shapes,"glass",0);
    if(["shadowMode","shadow","shadowX","shadowY","shadowBlur","shadowPower"].some(k=>own(v,k)))style(shapes,"shadow",value("shadow"));
    if(v.icon)rule(":where(svg.ico,.settings-icon,button svg)","color:"+v.icon);
    if(v.scroll){rule(":not(.sidebar-chat-list)::-webkit-scrollbar-thumb","background:"+v.scroll);rule(":where(*):not(.sidebar-chat-list)","scrollbar-color:"+v.scroll+" transparent");rule(".sidebar-chat-list","--sb-thumb:"+v.scroll)}
    if(v.selection)rule("::selection","background:"+v.selection);
    if(v.success)rule(".connection i.online","background:"+v.success);
    if(v.danger)rule(".window-close:hover","background:"+v.danger);
    if(v.accent)rule(".switch input:checked+span","background:"+v.accent);
    if(["gradA","gradB","angle","gradientPower"].some(k=>own(v,k))){
      const stop=k=>"color-mix(in srgb,"+value(k)+" "+value("gradientPower")+"%, transparent)";
      if(own(v,"angle"))vars.push("--ap-angle:"+v.angle+"deg");
      if(own(v,"gradA")||own(v,"gradientPower"))vars.push("--ap-start:"+stop("gradA"));
      if(own(v,"gradB")||own(v,"gradientPower"))vars.push("--ap-end:"+stop("gradB"));
      rule("#kg stop:first-child","stop-color:"+stop("gradA"));rule("#kg stop:last-child","stop-color:"+stop("gradB"));
    }
    function applyTargetOverrides(){for(const id of Object.keys(targets))for(const p of ["button","text","line","radius","width","glass","shadow","hover","active","pressed","disabled"]){
      const k="part."+id+"."+p;if(own(v,k))style(group(id),p,p==="glass"&&value("glassMode")==="off"?0:v[k]);
    }
    }
    if(v.frost!=="on")applyTargetOverrides();
    rules.unshift(":root,body:is(body,#appearance-root){"+vars.join(";")+"}");
    for(const id of ["panels","sidebar"]){
      const color=v["part."+id+".button"];
      if(color)rule(".sidebar","--sidebar-surface:"+color);
    }
    if(v.focus)rule(group("fields")+":focus-within","border-color:"+v.focus);
    if(v.shadowMode==="off")rule(shapes,"box-shadow:none");
    for(const [key,selector] of [["hover",".switch:hover span"],["active",".switch input:checked+span"]]){
      const color=v["part.toggle."+key];if(color)rule(selector,"background:"+color);
    }
    if(v["part.toggle.text"])rule(".switch span::after","background:"+v["part.toggle.text"]);
    const hasImage=!!draft.image&&value("wallImage")==="on";
    const area=hasImage?value("area"):"main";
    document.body.dataset.wallpaperArea=hasImage?area:"";
    const host=area==="window"?document.body:area==="shell"?main.closest(".app-shell"):main;
    if(wallpaper.parentNode!==host)host.prepend(wallpaper);
    wallpaper.hidden=!hasImage;
    if(hasImage&&area!=="window")rule(".topbar","background:"+(v["part.topbar.button"]||v["part.panels.button"]||v.panel||value("bg")));
    if(hasImage&&area!=="main"){
      for(const id of ["sidebar",...(area==="window"?["topbar","windowbar"]:[])]){
        const color=v["part."+id+".button"]||v["part.panels.button"]||value("panel");
        const custom=v["part."+id+".button"]||v["part.panels.button"];
        const wash=custom||"color-mix(in srgb,"+color+" 40%,transparent)";
        rule(targets[id][1],"background:"+wash);if(id==="sidebar")rule(".sidebar","--sidebar-surface:"+wash);
      }
    }
    if(v["part.chatButtons.text"])rule(":where(.composer button,.message-actions button) svg","color:"+v["part.chatButtons.text"]);
    regionRules(v,rule);
    document.body.dataset.frost=v.frost==="on"?"on":"off";
    if(v.frost==="on"){
      const mix=(color,percent)=>"color-mix(in srgb,"+color+" "+percent+"%,transparent)";
      for(const [selectors,k] of [
        [".sidebar,.windowbar,.topbar,.ap-glass-demo .ap-wall-side,.ap-glass-demo .ap-wall-header","panel"],
        [".set-group,.metric-card,.model-card,.history-item,.custom-model,.task-card,.message .message-content","card"],
        [".composer","input"],
        [".float-menu,.nav-menu,.modal,.chats-popup,.toast,.tooltip","menu"],
        [".settings-tab.active,.sidebar-chat.active,.nav-item.active,.float-item.selected","active"]
      ]){
        const sel=":where("+selectors+")";
        rule(sel,"background-color:"+mix(value(k),value("surfaceAlpha")));
        if(k==="panel")for(const surface of [".sidebar",".topbar"])rule(surface,"background-color:"+mix(value(k),value("surfaceAlpha")));
        rule(sel,"backdrop-filter:blur("+value("frostBlur")+"px)");
      }
      const reply=".message.assistant .message-content";
      rule(reply,"padding:11px 15px");
      rule(reply+" > :first-child","margin-top:0");
      rule(reply+" > :last-child","margin-bottom:0");
      rule(reply,"border:1px solid var(--appearance-line)");
      rule(reply,"border-radius:5px 15px 15px 15px");
      rule(".mini-chat "+reply,"padding:.9cqw 1.4cqw");
      // Keep header blur on a sibling layer so the card can sample the page below it.
      const expandedHeader=".topbar:has(.task-slot.is-open)";
      rule(expandedHeader,"backdrop-filter:none");
      rule(expandedHeader+"::before","backdrop-filter:blur("+value("frostBlur")+"px)");
      const controls=":where(.cs-btn,.model-btn,.seg,.task-cancel,.set-button,.new-chat,.menu-dots,.chats-btn,.primary-button,.secondary-button,.icon-button,.send-button,.modal-input,.custom-model-input input,.set-control input:not([type=checkbox],[type=range]),.set-control textarea,.custom-model-input button,.modal-actions button,.attachment-chip,.message-file,.message-actions button,.search-input,.ap-glass-demo .mini-input,.ap-glass-demo .ap-wall-side b)";
      rule(controls,"background-color:transparent");
      const fields=":where(.seg,.modal-input,.custom-model-input input,.set-control input:not([type=checkbox],[type=range]),.set-control textarea,.search-input,.ap-glass-demo .mini-input)";
      rule(fields,"background-color:"+mix(value("button"),value("controlAlpha")));
      rule(".sidebar-chats-heading","color:#fff");
      rule(":where(.send-button:not(.stop),.set-button.primary)","background:"+mix(value("accent"),value("controlAlpha")));
      rule(":is(.seg button.active,.seg button[aria-pressed=true])","font-weight:700");
      rule(controls+":not(.seg):is(:hover,[data-demo-hover]):not(:disabled)","background-color:"+mix(value("hover"),value("hoverAlpha")));
      const opacity=value("controlAlpha");
      const glassControls=controls;
      if(opacity>0){
        const light=draft.base==="light";
        const sheen="linear-gradient(180deg,"+mix("#fff",(light?70:16)*opacity/100)+","+mix("#fff",(light?15:3)*opacity/100)+")";
        // Selects use a background image for their arrow. Preserve that layer.
        rule(glassControls+":not(.cs-btn,.model-btn)","background-image:"+sheen);
        rule(":where(.send-button:not(.stop),.set-button.primary)","background-image:"+sheen);
        rule(":where(.cs-btn,.model-btn):not(:focus-visible,[aria-expanded=true])","box-shadow:inset 0 1px 0 "+mix("#fff",(light?70:16)*opacity/100));
      }
      const glassHosts=":where(.sidebar,.topbar,.set-group,.metric-card,.model-card,.history-item,.custom-model,.task-card,.message .message-content,.composer,.float-menu,.nav-menu,.modal,.chats-popup,.toast,.tooltip,.ap-glass-demo) *";
      rule(glassControls+":not("+glassHosts+")","backdrop-filter:blur("+value("frostBlur")+"px)");
      rule(".task-details-toggle:is(:hover,[data-demo-hover])","background:transparent");
      rule(".task-cancel","backdrop-filter:blur("+value("frostBlur")+"px)");
      rule(":is(.task-cancel,.task-cancel svg)","color:#fff");
      const customLine=own(v,"line");
      const rim=customLine?v.line:(draft.base==="light"?"#1e2330":"#ffffff");
      const rimAlpha=value("borderAlpha")*(customLine?1:.5);
      for(const name of ["appearance-line","st-line","line","menu-line"])vars.push("--"+name+":"+mix(rim,rimAlpha));
      rules[0]=":root,body:is(body,#appearance-root){"+vars.join(";")+"}";
      rule(":where(.new-chat,.settings-tab,.sidebar-chat,.nav-item,.float-item,.set-button,.window-control:not(.window-close),.model-btn):is(:hover,[data-demo-hover])","background-color:"+mix(value("hover"),value("hoverAlpha")));
      const iconButtons=":where(.sb-toggle,.composer .tool-button:not(.recording))";
      for(const state of ["",":is(:hover,[data-demo-hover])"]){
        rule(iconButtons+state,"background:none");
        rule(iconButtons+state,"color:white");
        rule(iconButtons+state+" svg","color:white");
      }
      rule(".attachment-type::before","background:linear-gradient(90deg,rgba(255,255,255,.16),rgba(255,255,255,.05))");
      rule(":is(.chat-dots,.menu-dots)","backdrop-filter:blur("+(value("frostBlur")+8)+"px)");
      rule(".chat-dots","background:rgba(255,255,255,.09)");
      rule(":is(.composer:focus-within,.cs-btn:is(:focus,[aria-expanded=true]),.modal-input:focus,.search-input:focus,.set-control :is(input,textarea):focus)","box-shadow:none");
      rule(":is(.composer:focus-within,.cs-btn:is(:focus,[aria-expanded=true]))","border-color:var(--appearance-line)");
      rule(".cs-btn:focus-visible","outline:1px solid currentColor");
      if(!v["local.model.bg"]&&!v["part.buttons.button"]&&!own(draft.values,"button"))rule(".composer-model-trigger:not(:hover,[aria-expanded=true])","background:none");
      rule(".composer-model-trigger:not(:hover,[aria-expanded=true])","backdrop-filter:none");
      rule(".composer-model-trigger:not(:hover,[aria-expanded=true])","box-shadow:none");
      rule(":is(.chat-options label,.chat-style-label,.chat-options small)","color:white");
      const sendColor=v["local.send.hover"]||v["local.send.bg"]||value("accent");
      rule(".composer .send-button:not(.stop):is(:hover,[data-demo-hover])","background-color:"+mix(sendColor,value("controlAlpha")));
      rule(".composer .send-button:not(.stop):is(:hover,[data-demo-hover])","box-shadow:0 0 0 1px "+mix(sendColor,45));
      rule(".sidebar-action:is(:hover,[data-demo-hover])","background-color:"+mix(value("hover"),value("hoverAlpha")));
      applyTargetOverrides();
    }
    if(v.frost==="on"||v["local.settings.bg"]||v["local.regionsettings.surface"]||v.card||v.panel||v["part.settings.button"])rule(":where(.set-group .set-row.sub)","background:transparent");
    localRules(v,rule);
    const css=rules.join("\n");if(sheet.textContent!==css)sheet.textContent=css;
    if(studio){studio.live.textContent=css;studio.body.classList.toggle("light",draft.base==="light")}
    glow.hidden=value("wallImage")==="on";
    const customGlow=glow.hidden||["glowMode","glowPower","glowColor","glowBlur","glowX","glowY","glowSize"].some(k=>own(v,k));
    main.classList.toggle("appearance-layered",Boolean(customGlow));
    if(customGlow){
      glow.style.background="radial-gradient(ellipse at "+value("glowX")+"% "+value("glowY")+"%,"+value("glowColor")+" 0,transparent "+value("glowSize")+"%)";
      glow.style.opacity=value("glowMode")==="off"?0:value("glowPower")/100;glow.style.filter="blur("+value("glowBlur")+"px)";
    }
    if(seenImage!==draft.image)refreshPhoto(draft.image);
    if(draft.image){
      photo.style.backgroundSize=({fill:"100% 100%",none:"auto"})[value("fit")]||value("fit");
      photo.style.backgroundPosition=value("x")+"% "+value("y")+"%";
      photo.style.transformOrigin=photo.style.backgroundPosition;photo.style.transform="scale("+value("zoom")/100+")";
      photo.style.filter="blur("+value("blur")+"px) brightness("+value("brightness")+"%) contrast("+value("contrast")+"%) saturate("+value("saturation")+"%)";
      photo.style.opacity=value("opacity")/100;
      tint.style.background="linear-gradient("+value("tint")+","+value("tint")+"),rgb(0 0 0 / "+value("dim")+"%)";
    }
    tint.hidden=!draft.image;syncWallpaperPreview();
  }


  const picked={};
  let summary,undoButton,redoButton,saveButton;
  const el=(tag,cls="",text="")=>{const node=document.createElement(tag);node.className=cls;node.textContent=text;return node};
  function button(label,fn,cls="set-button"){
    const b=el("button",cls,l(label));b.type="button";b.onclick=async()=>{try{await fn()}catch(err){inform(err)}};return b;
  }
  function status(){
    if(!mounted)return;
    const profile=profiles.find(p=>p.id===selected),dirty=!same(draft,saved());
    summary.textContent=(profile?.name||names[draft.base])+(dirty?" · "+l("Есть изменения|Edited"):"");
    undoButton.disabled=!undo.length;redoButton.disabled=!redo.length;
    saveButton.disabled=Boolean(profile)&&!dirty;
  }
  let page="home";
  const routes={
    general:["Общий стиль|General style","Цвета текста, акценты, рамки и скругления|Text colors, accents, borders and corners","◈"],
    glass:["Стеклянный эффект|Glass effect","Прозрачность кнопок и панелей, размытие фона|Button and panel opacity, background blur","◇"],
    wallpaper:["Обои и фон|Wallpaper and background","Цвет фона, обои и свечение|Background color, wallpaper and glow","▧"],
    chat:["Чат|Chat","Сообщения, поле ввода, кнопки и карточки|Messages, composer, buttons and cards","◌"],
    sidebar:["Боковая панель|Sidebar","Список чатов, новый чат и мониторинг|Conversations and system monitoring","◫"],
    top:["Верхняя панель|Header","Оформление шапки и выбора модели|Header and model picker appearance","▤"],
    settings:["Настройки приложения|Application settings","Оформление вкладок, полей и переключателей|Tab, field and switch appearance","⚙"],
    menus:["Меню и подсказки|Menus and tooltips","Меню, подсказки и всплывающие окна|Menus, tooltips and dialogs","⠿"]
  };
  function navigate(next){
    const from=page;page=next;render();
    const view=panel.closest(".view");if(view)view.scrollTop=0;
    const target=next==="home"?panel.querySelector('[data-route="'+from+'"]'):panel.querySelector(".ap-back");
    target?.focus({preventScroll:true});
  }
  function section(title){
    const body=el("section","set-group ap-group ap-card");
    body.append(el("h3","",l(title)));panel.append(body);return body;
  }
  function toolbar(){
    const row=el("div","ap-toolbar");summary=el("small","ap-current");
    undoButton=button("Отменить|Undo",()=>historyStep(true));redoButton=button("Повторить|Redo",()=>historyStep(false));saveButton=button("Сохранить профиль|Save profile",save);
    row.append(summary,undoButton,redoButton,saveButton);panel.append(row);
  }
  function landscape(area){
    const art=el("span","ap-landscape");
    const picture='<rect width="200" height="128" fill="#77759f"/><circle cx="158" cy="33" r="13" fill="#e1cce0"/><path d="M0 112 56 50 82 79 113 40 200 112V128H0Z" fill="#515376"/><path d="m0 112 42-39 41 36 58-48 59 45v22H0Z" fill="#343a59"/>';
    art.innerHTML='<svg viewBox="0 0 200 128" preserveAspectRatio="none" aria-hidden="true">'+picture+(area==="window"?'':'<rect x="48" width="152" height="19" fill="#232632"/>')+(area==="main"?'<rect width="48" height="128" fill="#292c36"/>':'<rect width="48" height="128" opacity=".22"/>')+'<circle cx="9" cy="9" r="3" fill="#b3a5ff"/><path d="M9 35h29M9 45h23M9 55h27" stroke="#adadbf" stroke-width="3" stroke-linecap="round"/><rect x="68" y="106" width="110" height="13" rx="4" fill="#222331"/></svg>';
    return art;
  }
  function renderWallpaper(){
    const image=value("wallImage")==="on",tabs=actions(panel);
    tabs.classList.add("ap-wall-tabs");
    for(const [id,title] of [["off","Цвет|Color"],["on","Изображение|Image"]]){
      const b=button(title,()=>{if(id!==value("wallImage")){change("wallImage",id);paint();render()}});b.setAttribute("aria-pressed",String(id===value("wallImage")));tabs.append(b);
    }
    const card=section(image?"Текущие обои|Current wallpaper":"Основной фон|Canvas");
    if(image){
      const miniature=el("div","ap-wall-sample");card.append(miniature);
      const upload=filePicker(card,"image/png,image/jpeg,image/webp",draft.image?"Заменить|Replace":"Выбрать изображение|Choose image",async f=>{
        if(f.size>18*1024**2)throw Error(l("Максимальный размер фона — 18 МБ|Wallpaper limit is 18 MB"));
        const owner=draft,id=await validImage(await readURI(f));if(owner!==draft)return;
        remember();draft.image=id;paint();persist();render();
      });
      const row=actions(card,el("strong","",l("Фоновое изображение|Background image")),upload);
      if(draft.image)row.append(button("Удалить|Remove",()=>{remember();draft.image=null;paint();persist();render()}));
      const areas=section("Область применения|Wallpaper area");editBox(areas,"area");
      const settings=section("Настройка изображения|Image settings");settings.classList.add("ap-image-settings");
      for(const key of ["zoom","dim","blur","fit"])editBox(settings,key);
      const position=el("fieldset","ap-image-position");position.append(el("legend","",l("Положение изображения|Image position")));const map=el("div","ap-position-map");map.setAttribute("aria-hidden","true");map.append(el("i"));position.append(map);settings.append(position);
      for(const key of ["x","y"])editBox(position,key);
      actions(settings,button("Сбросить настройки изображения|Reset image settings",()=>resetCategory(["zoom","dim","blur","fit","x","y"])));
    }else{
      card.firstElementChild.remove();
      const sample=el("div","ap-wall-sample ap-color-sample");card.append(sample);editBox(card,"bg");
    }
    syncWallpaperPreview();
    if(image)return;
    const details=el("details","set-group ap-group ap-section ap-glow-settings");
    const heading=el("summary");
    heading.append(el("strong","",l("Фоновое свечение|Background glow")),el("small","",l("Цвет, интенсивность, размер и положение|Color, intensity, size and position")));
    details.append(heading);
    for(const key of ["glowMode","glowColor","glowPower","glowSize","glowBlur","glowX","glowY"])editBox(details,key);
    if(value("glowMode")==="off")for(const row of details.querySelectorAll(".ap-editor:not([data-key=glowMode])"))row.inert=true;
    details.open=glowExpanded;details.ontoggle=()=>{if(details.isConnected)glowExpanded=details.open};panel.append(details);
  }
  let glowExpanded=false;
  function syncWallpaperPreview(){
    const dot=panel.querySelector(".ap-position-map i");
    if(dot){dot.style.left=value("x")+"%";dot.style.top=value("y")+"%"}
    if(studio?.body.dataset.region==="chat"){
      const bg=studio.body.querySelector(".chat-sample-backdrop");
      if(bg){bg.replaceChildren(photo.cloneNode(),tint.cloneNode(),glow.cloneNode());const image=!!draft.image&&value("wallImage")==="on";bg.children[0].hidden=bg.children[1].hidden=!image;bg.children[2].hidden=value("wallImage")==="on";bg.style.background=getComputedStyle(main).background}
    }
    const sample=panel.querySelector(".ap-wall-sample");if(!sample)return;sample.style.backgroundColor=value("bg");sample.replaceChildren(photo.cloneNode(),tint.cloneNode(),glow.cloneNode());const g=sample.lastElementChild;
    if(sample.classList.contains("ap-color-sample")){
      sample.firstElementChild.hidden=true;sample.children[1].hidden=true;
      const title=el("div","mini-welcome");title.append(el("strong","","Kernel AI"),el("span","",l("Ваш локальный AI-помощник|Your local AI assistant")));sample.append(title);
    }else{
      if(!draft.image||value("wallImage")==="off"){sample.firstElementChild.hidden=true;sample.children[1].hidden=true;if(sample.classList.contains("ap-glass-demo"))sample.prepend(landscape("window"))}
      const frame=el("div","ap-wall-frame");frame.dataset.area=value("area");
      const side=el("div","ap-wall-side");side.append(el("b","",l("+ Новый чат|+ New chat")),el("span","mini-lines"),el("span","mini-metrics"));
      side.prepend(el("strong","mini-brand","K   Kernel AI"));
      const header=el("div","ap-wall-header",l("Чат|Chat"));
      header.append(el("span","","—  □  ×"));
      const chat=el("div","mini-chat");
      chat.inert=true;
      const messages=el("div","messages");
      messages.append(createMessage("user",l("Привет! Как дела?|Hi! How are you?")).wrap,
        createMessage("assistant",l("Привет! Чем могу помочь?|Hello! How can I help?")).wrap);
      chat.append(messages,el("div","mini-input",l("Напишите сообщение…|Write a message…")));
      frame.append(side,header,chat);
      sample.append(frame);
    }
    g.hidden=value("wallImage")==="on";g.style.background="radial-gradient(ellipse at "+value("glowX")+"% "+value("glowY")+"%,"+value("glowColor")+" 0,transparent "+value("glowSize")+"%)";g.style.opacity=value("glowMode")==="off"?0:value("glowPower")/100}
  function cloneExample(selector){
    const original=document.querySelector(selector);
    if(!original)return "";
    const copy=original.cloneNode(true);
    for(const node of [copy,...copy.querySelectorAll("*")]){
      for(const attr of [...node.attributes])if(/^(id$|on|data-|aria-controls|tabindex|autofocus|style$)/.test(attr.name))node.removeAttribute(attr.name);
      node.classList.remove("pywebview-drag-region","collapsed","is-disabled");
      if(node.matches("input[type=file]"))node.remove();
      node.removeAttribute("inert");
      if(node.matches("input,textarea"))node.value="";
    }
    return copy.outerHTML;
  }
  function previewMarkup(){
    const example=t=>l(t),composer=()=>cloneExample(".composer");
    if(page==="sidebar")return '<aside class="sidebar">'+cloneExample(".brand")+cloneExample(".new-chat")+'<div class="sidebar-chats-heading"><span>'+example("Ваши чаты|Your chats")+'</span></div>'+["Помоги написать код|Help me write code","Новая беседа|New conversation","Объяснить тему|Explain a topic"].map((t,i)=>'<button class="sidebar-chat '+(i===0?"active":"")+'"><span class="sidebar-chat-title">'+example(t)+'</span></button>').join("")+["ЦП|CPU","ГП|GPU","ОЗУ|RAM"].map((t,i)=>'<div class="metric-card"><div><span>'+example(t)+'</span><b>'+[12,17,47][i]+'%</b></div><div class="meter"><i style="width:'+ [12,17,47][i]+'%"></i></div></div>').join("")+'<div class="connection"><i class="online"></i><span>'+example("Ollama подключена|Ollama connected")+'</span></div><div class="profile-menu-wrap">'+cloneExample(".profile-card")+cloneExample(".menu-dots")+'</div></aside>';
    if(page==="top")return cloneExample(".topbar");
    if(page==="chat"){
      const sample=chatStage==="welcome"?cloneExample(".welcome"):
        createMessage("user",example("Привет!|Hello!"),{files:[{name:"example.pdf"}]}).wrap.outerHTML+
        createMessage("assistant",example("Привет! Чем могу помочь?|Hello! How can I help?")).wrap.outerHTML;
      return sample+composer()+cloneExample(".model-picker");
    }
    if(page==="menus")return '<div class="tooltip"><span class="tip-title">'+example("Скопировать|Copy")+'</span></div><div class="float-menu"><button class="float-item">'+example("Переименовать|Rename")+'</button><button class="float-item">'+example("Скопировать|Copy")+'</button></div><div class="modal"><h3>'+example("Сохранить изменения?|Save changes?")+'</h3><button class="set-button">'+example("Сохранить|Save")+'</button></div>';
    return '<div class="settings-tabs"><button class="settings-tab active">'+example("Основные|General")+'</button><button class="settings-tab">'+example("Голос|Voice")+'</button></div><div class="settings-panel active"><section class="set-group"><div class="set-row"><div class="set-text"><h4>Kernel AI</h4><p>'+example("Настройки приложения|Application settings")+'</p></div></div><div class="set-row"><button class="set-button">'+example("Проверить|Check")+'</button><label class="switch"><input type="checkbox" checked><span></span></label><label class="switch"><input type="checkbox"><span></span></label></div><div class="set-row"><button class="set-select cs-btn">'+example("Русский|English")+' ▾</button></div></section></div>';
  }
  function makePreview(parent){
    const host=el("div","studio-preview");parent.append(host);
    const shadow=host.attachShadow({mode:"open"});
    const stylesReady=Promise.all(Array.from(document.querySelectorAll('head link[rel=stylesheet]'),link=>new Promise(resolve=>{
      const clone=link.cloneNode();clone.onload=clone.onerror=resolve;shadow.append(clone);
    })));
    const live=el("style"),layout=el("style");
    layout.textContent="*,*::before,*::after{transition:none!important}body{display:grid!important;gap:10px;height:auto;width:100%;padding:10px;overflow:hidden;border-radius:12px;box-sizing:border-box}.sidebar{display:flex;width:100%;padding:9px;gap:5px;border-radius:10px}.brand{padding:4px}.side-label{margin-top:8px}.metric-card{width:100%;margin:0}.sidebar .new-chat{min-height:36px}.sidebar-chat{width:100%}.topbar,.windowbar{height:auto;min-height:34px;padding:4px;flex-wrap:wrap}.welcome{margin:0}.welcome h1{font-size:21px}.composer{width:100%;margin:0;padding:4px;flex-wrap:wrap;min-width:0;max-width:100%}.composer textarea{min-width:0;width:100%;flex:auto}.float-menu,.modal,.tooltip{display:block;position:static;opacity:1;visibility:visible;transform:none;width:auto;max-width:100%;pointer-events:auto}.set-row{padding:6px;gap:4px;flex-wrap:wrap}.set-select{min-width:0}.settings-tabs{position:static}.settings-panel{display:block}.connection{margin:0}.ap-picked{outline:2px solid #a798ff!important;outline-offset:-2px;box-shadow:inset 0 0 0 3px #201939!important} [data-part]{cursor:pointer!important}";
    const body=el("body",document.body.classList.contains("light")?"light":"");
    host.setAttribute("aria-label",l("Интерактивный предпросмотр|Interactive preview"));
    body.dataset.region=page;
    body.innerHTML=previewMarkup();
    if(page==="top"||page==="chat"){
      const width=page==="top"?650:0;
      layout.textContent+=".topbar,.windowbar{flex-wrap:nowrap;white-space:nowrap}.windowbar{height:38px}.composer{flex-wrap:nowrap;align-items:center}.composer .attachments:empty{display:none}.composer textarea{width:auto;flex:1;min-width:0}";
      if(page==="chat"){
        body.prepend(el("div","chat-sample-backdrop"));
        layout.textContent+="body{position:relative;isolation:isolate;min-height:220px;align-content:space-between}.chat-sample-backdrop,.chat-sample-backdrop>div{position:absolute;inset:0;pointer-events:none;background-repeat:no-repeat}.chat-sample-backdrop{overflow:hidden;z-index:-1}.welcome{width:100%;max-width:none}.welcome h1{font-size:23px;margin:6px}.message-actions{display:flex;justify-content:flex-start}";
      }
      const fit=()=>{body.style.width=width?width+"px":"100%";body.style.zoom=width?Math.min(1,host.clientWidth/width):1};
      const observer=new ResizeObserver(fit);observer.observe(host);studioObserver=observer;fit();
    }
    const logo=document.querySelector("body>svg");if(logo)body.prepend(logo.cloneNode(true));
    if(page==="chat"){const picker=body.querySelector(".model-picker");if(picker)picker.hidden=false}
    for(const n of body.querySelectorAll("button,input,textarea,select"))n.tabIndex=-1;
    shadow.append(layout,live,body);studio={body,live,stylesReady};
    live.textContent=sheet.textContent;syncWallpaperPreview();
    return body;
  }
  function objectEditor(){
    const ids=page==="chat"?["regionchat",...(chatStage==="welcome"?["welcome"]:["user","reply","actions","files"]),"input","send","attach","model"]:sectionParts[page];
    if(page==="chat"){
      const row=actions(panel);row.classList.add("chat-stage-tabs");for(const [id,title] of [["welcome","Стартовый экран|Welcome"],["messages","Переписка|Conversation"]]){
        const b=button(title,()=>{chatStage=id;render()});b.setAttribute("aria-pressed",String(id===chatStage));row.append(b);
      }
    }
    if(page!=="chat")panel.append(el("p","set-note",l("Выберите элемент в предпросмотре или в списке.|Choose an element in the preview or list.")));
    const columns=el("div","studio-columns"),left=el("div","studio-left"),right=el("div","studio-right");
    columns.classList.toggle("studio-wide-preview",page==="top");
    if(page==="chat")columns.classList.add("studio-chat");
    columns.append(left,right);panel.append(columns);if(page!=="chat")left.append(el("strong","",l("Предпросмотр|Preview")));
    const preview=makePreview(left),list=el("div","studio-list"),editor=el("section","set-group ap-group");right.append(list,editor);
    const chatGroups={model:["Выбор модели|Model picker"],regionchat:["Общее оформление|Appearance"],welcome:["Приветствие|Welcome"],user:["Сообщения пользователя|User messages"],reply:["Ответы ассистента|Assistant replies"],actions:["Действия и вложения|Actions and attachments","files"],input:["Поле ввода|Composer"],send:["Кнопки|Buttons","attach"]};
    const groupFor=id=>page==="chat"?(Object.keys(chatGroups).find(k=>chatGroups[k].slice(1).includes(id))||id):id;
    const choose=id=>{
      const group=groupFor(id);
      selections[page]=id;preview.classList.toggle("ap-picked",id.startsWith("region"));
      for(const n of preview.querySelectorAll("[data-part]")){n.classList.toggle("ap-picked",n.dataset.part===id);n.removeAttribute("data-demo-hover")}
      for(const b of list.children)b.setAttribute("aria-pressed",String(b.dataset.part===group));
      editor.replaceChildren(el("h3","",l(page==="chat"?chatGroups[group][0]:parts[id].title)));
      const members=page==="chat"?[group,...chatGroups[group].slice(1)]:[id];
      for(const member of members){
        const id=member;if(members.length>1)editor.append(el("h4","",l(parts[id].title)));
      const keys=parts[id].keys.map(k=>"local."+id+"."+k);
      for(const key of keys)editBox(editor,key);
      if(parts[id].keys.some(k=>k==="hover"||k==="hoverIcon")){
        editor.append(button("Показать наведение|Preview hover",()=>{const p=parts[id];preview.querySelector(p.overrides.hover||p.selector)?.toggleAttribute("data-demo-hover")}));
      }
      editor.append(button("Сбросить элемент|Reset element",()=>resetCategory(keys)));
      }
    };
    for(const id of ids){
      const p=parts[id];if(groupFor(id)===id){const b=button(page==="chat"?chatGroups[id][0]:p.title,()=>choose(id),"set-button studio-item");b.dataset.part=id;list.append(b)}
      for(const n of preview.querySelectorAll(p.selector))n.dataset.part=id;
    }
    // Cancel native controls, including opening a file picker, before handling selection.
    preview.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();const n=event.target.closest("[data-part]");if(n)choose(n.dataset.part)},true);
    preview.addEventListener("pointerdown",e=>e.preventDefault());
    choose(ids.includes(selections[page])?selections[page]:ids[0]);
    studio.stylesReady.then(()=>{
      if(studio?.body===preview&&!editor.contains(document.activeElement))choose(selections[page]);
    });
  }
  function select(parent,items,id,fn,label){
    const node=el("select","set-select");node.setAttribute("aria-label",l(label));
    for(const [key,name] of items)node.add(new Option(name,key));
    node.value=id;parent.append(node);enhanceSelect(node);node.parentNode.querySelector("button").setAttribute("aria-label",l(label));
    node.onchange=()=>fn(node.value);return node;
  }
  function actions(parent,...buttons){const row=el("div","ap-actions");row.append(...buttons);parent.append(row);return row}
  function editBox(parent,key){
    const s=spec(key),v=value(key),box=el("div","ap-editor"),label=l(key.startsWith("local.")?({"local.bottom.text":"Цвет текста и иконок|Text and icon color","local.bottom.bg":"Цвет фона кнопки меню|Menu button background","local.bottom.hover":"Цвет кнопки меню при наведении|Menu button hover color"})[key]||(key.startsWith("local.region")&&key.endsWith(".accent")?"Акцент области|Region accent":localLabels[key.split(".").pop()]):key.endsWith(".button")?"Фон|Background":labels[key]||labels[key.split(".").pop()]);
    const local=key.startsWith("local."),prop=key.split(".").pop();
    box.dataset.key=key;
    if(s.type!=="range"&&key!=="area")box.append(el("span","ap-label",label));
    const commit=(x,live=false)=>change(key,x,live);
    if(s.type==="color"){
      const hex=canonical(v),p=el("input","ap-swatch"),field=el("input","modal-input ap-code"),alpha=el("input"),out=el("output");
      p.type="color";p.value=hex.slice(0,7);p.setAttribute("aria-label",label);field.value=hex;field.spellcheck=false;field.setAttribute("aria-label","HEX / RGB / RGBA");
      alpha.type="range";alpha.min=0;alpha.max=100;alpha.value=Math.round(parseInt(hex.slice(7),16)*100/255);
      alpha.setAttribute("aria-label",l("Непрозрачность|Opacity"));
      const opacity=el("label","ap-slider",l("Непрозрачность|Opacity"));out.textContent=alpha.value+"%";opacity.append(alpha,out);
      function update(live){
        const color=p.value+(alpha.value==Math.round(parseInt(hex.slice(7),16)*100/255)?hex.slice(7):Math.round(alpha.value*255/100).toString(16).padStart(2,"0"));
        field.value=color;out.textContent=alpha.value+"%";if(color!==hex||own(draft.values,key)||hasGradient)commit(color,live);
      }
      p.oninput=alpha.oninput=()=>update(true);p.onchange=alpha.onchange=()=>update(false);
      field.oninput=()=>field.setCustomValidity("");
      field.onchange=()=>{try{const color=canonical(field.value);if(color!==hex||trigger.style.backgroundImage)commit(color);render()}catch(e){field.setCustomValidity(e.message);field.reportValidity()}};
      field.onkeydown=e=>{if(e.key==="Enter")field.blur()};
      const line=el("div","ap-colors");const trigger=el("button","ap-color-trigger");trigger.type="button";trigger.style.setProperty("background-color",hex,"important");trigger.setAttribute("aria-label",label);
      const picker=el("div","ap-color-popup");picker.popover="auto";picker.append(p,field);trigger.popoverTargetElement=picker;line.append(trigger,picker);box.append(line);
      picker.append(opacity);
      const sample=local&&!own(draft.values,key)&&["indicator","bg"].includes(prop)&&studio?.body.querySelector(parts[key.split(".")[1]].overrides[prop]||parts[key.split(".")[1]].selector);
      const gradient=sample&&getComputedStyle(sample).backgroundImage;
      const hasGradient=Boolean(gradient&&gradient.includes("gradient("));
      if(hasGradient){
        trigger.style.backgroundImage=gradient;
        line.prepend(el("small","ap-inherit",l("Градиент из темы|Theme gradient")));
      }
      const position=()=>{
        if(!picker.matches(":popover-open"))return;
        const r=trigger.getBoundingClientRect(),w=picker.offsetWidth,h=picker.offsetHeight;
        picker.style.left=Math.max(6,Math.min(innerWidth-w-6,r.right-w))+"px";
        picker.style.top=Math.max(6,Math.min(innerHeight-h-6,r.bottom+6+h<=innerHeight?r.bottom+6:r.top-h-6))+"px";
      };
      picker.addEventListener("toggle",()=>{
        if(picker.matches(":popover-open")){position();window.addEventListener("scroll",position,true);window.addEventListener("resize",position)}
        else{window.removeEventListener("scroll",position,true);window.removeEventListener("resize",position)}
      });
      const sync=()=>{trigger.style.backgroundImage="none";trigger.style.setProperty("background-color",field.value,"important")};p.addEventListener("input",sync);alpha.addEventListener("input",sync);
    }else if(s.type==="range"){
      /* every slider reads in %; pixel parameters are shown as a share of their own range (the stored value stays in px) */
      const pxProps=["radius","width","glass","frostBlur","glowBlur","shadowBlur","shadowX","shadowY","blur"];
      const show=x=>prop==="angle"?x+"°":(pxProps.includes(prop)&&s.max?Math.round(x/s.max*100):x)+"%";
      const title=label.replace(/,\s*(?:px|%|°)\s*$/,"");
      const slider=el("input"),amount=el("output","",show(v));slider.type="range";slider.min=s.min;slider.max=s.max;slider.value=v;slider.setAttribute("aria-label",title);
      const line=el("label","ap-slider",title);line.append(slider,amount);box.append(line);
      slider.oninput=()=>{amount.value=show(+slider.value);commit(+slider.value,true)};slider.onchange=()=>commit(+slider.value);
    }else if(key==="area"){
      const row=el("div","ap-areas");for(const [id,title] of [["main","Основная область|Workspace"],["shell","Область и боковая панель|Workspace and sidebar"],["window","Всё приложение|Entire window"]]){const btn=button(title,()=>{commit(id);render()},"set-button ap-area");btn.dataset.area=id;btn.setAttribute("aria-pressed",String(id===v));btn.prepend(landscape(id));row.append(btn)}box.append(row);
    }else if(key==="shadowMode"||key==="glowMode"||key==="frost"){
      const wrap=el("label","switch"),input=el("input");input.type="checkbox";input.checked=v==="on";input.setAttribute("aria-label",label);input.onchange=async()=>{
        if(key==="frost"&&input.checked){
          const exceptions=Object.keys(draft.values).filter(k=>/^(local\.(?!region)|part\.).*\.(bg|button|line|glass|hover|active)$/.test(k));
          if(exceptions.length){
            const all=await uiConfirm({title:l("Индивидуальное оформление|Individual appearance"),message:l("Применить стекло также к ранее настроенным элементам?|Apply glass to previously customized elements too?"),confirmText:l("Применить ко всем|Apply to all"),cancelText:l("Оставить исключения|Keep exceptions")});
            remember();for(const k of exceptions){if(all)draft.values["mask."+k]="on";else delete draft.values["mask."+k]}
            draft.values.frost="on";paint();persist();render();return;
          }
        }
        commit(input.checked?"on":"off");render()
      };wrap.append(input,el("span"));box.append(wrap);
    }else{
      const options=key==="area"?[["main",l("Основная область|Workspace")],["shell",l("Область и боковая панель|Workspace and sidebar")],["window",l("Всё приложение|Entire window")]]:key==="fit"?[["cover",l("Заполнить|Cover")],["contain",l("Вместить|Contain")],["fill",l("Растянуть|Stretch")],["none",l("Исходный размер|Actual size")]]:[["on",l("Включено|On")],["off",l("Выключено|Off")]];
      select(box,options,v,x=>commit(x),label);
    }
    if(local){const note=el("small","ap-inherit");const updateNote=()=>{note.replaceChildren();if(own(draft.values,key)){note.append(button("Сбросить|Reset",()=>{change(key,undefined);paint();render()}))}else note.textContent=l(["line","text","radius","accent"].includes(prop)?"Из общего стиля|Inherited from general style":"Из темы|From theme")};updateNote();box.addEventListener("change",updateNote);box.append(note)}
    for(const range of box.querySelectorAll("input[type=range]")){const fill=()=>range.style.setProperty("--fill","calc(7px + (100% - 14px) * "+(range.value-range.min)/(range.max-range.min)+")");fill();range.addEventListener("input",fill)}
    parent.append(box);
  }
  function block(title,keys,types=[]){
    const body=section(title),id=picked[title]||types[0];
    if(types.length>1)select(body,types.map(k=>[k,l(targets[k][0])]),id,k=>{picked[title]=k;render()},title);
    const settings=keys.map(k=>id&&k!=="focus"?"part."+id+"."+k:k);
    const grid=el("div","ap-controls");body.append(grid);
    for(const key of settings)editBox(grid,key);
    if(keys.includes("frost")&&value("frost")==="off")for(const row of Array.from(grid.children).slice(1))row.inert=true;
    if(keys.includes("glowMode")&&value("glowMode")==="off")for(const row of Array.from(grid.children).slice(1))row.inert=true;
    if(keys.includes("glowX")){
      const position=el("fieldset","ap-position");position.append(el("legend","",l("Положение свечения|Glow position")));
      position.append(...Array.from(grid.children).slice(-2));grid.append(position);
    }
    actions(body,button("Сбросить блок|Reset block",()=>resetCategory(settings)));
  }
  function resetValues(keys,clearImage=false){
    if(!keys.some(k=>own(draft.values,k))&&!(clearImage&&draft.image))return;
    remember();if(clearImage)draft.image=null;for(const k of keys){delete draft.values[k];delete draft.values["mask."+k]}paint();persist();render();
  }
  async function resetCategory(keys,clearImage=false){if(await approve("Сбросить раздел?|Reset section?"))resetValues(keys,clearImage)}
  function historyStep(back){
    const from=back?undo:redo,to=back?redo:undo;if(!from.length)return;
    to.push(copy(draft));draft=from.pop();pendingEdit=null;paint();persist();render();
  }
  function swatch(theme){
    const v={...presets[theme.base],...theme.values},light=theme.base==="light";
    const node=el("span","ap-preview");node.setAttribute("aria-hidden","true");node.style.background=v.bg||schema.bg.initial[Number(light)];
    for(const key of ["panel","card","accent"]){
      const chip=el("i");chip.style.background=v[key]||schema[key].initial[Number(light)];node.append(chip);
    }
    return node;
  }
  async function askName(initial){
    const input=await uiPrompt({title:l("Название профиля|Profile name"),value:initial,confirmText:l("Сохранить|Save")});
    if(!input)return null;
    if(input.length>80)throw Error(l("Название должно быть короче 81 символа|Use up to 80 characters"));
    return input;
  }
  function addProfile(name,theme){
    const p={id:crypto.randomUUID(),name,theme:copy(theme)};
    profiles.push(p);switchTo(theme,p.id);
  }
  async function createProfile(){
    const name=await askName((profiles.find(p=>p.id===selected)?.name||names[draft.base])+" · "+l("Копия|Copy"));
    if(name)addProfile(name,draft);
  }
  async function save(){
    const p=profiles.find(p=>p.id===selected);
    if(!p)return createProfile();
    await persist({...p,theme:copy(draft)});render();
  }
  async function removeProfile(p){
    if(!await uiConfirm({title:l("Удалить профиль?|Delete profile?"),message:p.name,confirmText:l("Удалить|Delete"),danger:true}))return;
    profiles=profiles.filter(x=>x.id!==p.id);switchTo(fresh(draft.base),null);
  }
  function filePicker(parent,accept,label,callback){
    const file=el("input");file.type="file";file.hidden=true;file.accept=accept;parent.append(file);
    file.onchange=async()=>{const f=file.files[0];file.value="";if(f)try{await callback(f)}catch(err){inform(err)}};
    return button(label,()=>file.click());
  }
  async function validImage(uri){
    if(typeof uri!=="string"||uri.length>24*1024**2||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(uri))throw Error(l("Нужен файл PNG, JPEG или WebP до 18 МБ|Choose a PNG, JPEG or WebP up to 18 MB"));
    const img=new Image();img.src=uri;await img.decode();
    return api().store_wallpaper(uri);
  }
  function readURI(file){return new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);reader.readAsDataURL(file)})}
  async function importProfile(f){
    if(f.size>26*1024**2)throw Error(l("Файл оформления слишком большой|Theme file is too large"));
    const data=JSON.parse(await f.text());
    if(!dict(data)||data.format!=="kernel-appearance"||![0,1].includes(data.version)||typeof data.name!=="string"||!data.name.trim()||data.name.length>80)throw Error(l("Неизвестный формат оформления|Unknown theme format"));
    const t=validate(data.version===0?{base:data.base,values:data.values,image:null}:data.theme);
    if(t.image&&!data.wallpaper)throw Error(l("В файле отсутствует фон|Wallpaper missing from file"));
    if(data.wallpaper!=null){
      const id=await validImage(data.wallpaper);if(t.image&&t.image!==id)throw Error(l("Изображение повреждено|Wallpaper mismatch"));t.image=id;
    }
    if(!same(draft,saved())&&!await approve("Открыть импортированный профиль?|Open imported profile?"))return;
    addProfile(data.name.trim(),t);
  }
  async function exportProfile(){
    const theme=copy(draft),name=profiles.find(p=>p.id===selected)?.name||names[theme.base];
    const wallpaper=theme.image?await api().load_wallpaper(theme.image):null;
    await api().export_appearance({format:"kernel-appearance",version:1,name,theme,wallpaper});
  }
  function render(){
    if(!mounted)return;
    studioObserver?.disconnect();studioObserver=null;studio=null;panel.replaceChildren();
    if(page==="home"){
      panel.append(el("h2","ap-heading",l("Кастомизация|Customization")));
          const header=el("section","set-section"),title=el("h2","",l("Темы оформления|Appearance themes")),head=el("div","set-group ap-group");
    head.append(title);header.append(head);panel.append(header);
    const grid=el("div","ap-presets");
    for(const base of Object.keys(presets)){
      const b=button(names[base],()=>choose(base),"set-button ap-preset");b.prepend(swatch(fresh(base)));b.setAttribute("aria-pressed",String(draft.base===base&&!selected));grid.append(b);
    }
    head.append(grid);
    const profilesLink=button("Мои профили|My profiles",()=>navigate("profiles"),"ap-profiles-link");
    const arrow=el("span","ap-arrow","›");arrow.setAttribute("aria-hidden","true");profilesLink.append(arrow);head.append(profilesLink);

      panel.append(el("h3","ap-subheading",l("Настройка оформления|Customize appearance")));
      for(const [id,[name,description,icon]] of ["general","wallpaper","glass","sidebar","top","chat","settings","menus"].map(id=>[id,routes[id]])){
        const link=button("",()=>navigate(id),"set-group ap-route");
        link.dataset.route=id;const copy=el("span","ap-route-copy");
        copy.append(el("strong","",l(name)),el("small","",l(description)));
        const graphic=el("span","ap-route-icon");
        const symbol={general:"palette",wallpaper:"image",glass:"layers",sidebar:"panel-left",top:"panel-top",chat:"messages-square",settings:"sliders-horizontal",menus:"panels-top-left"}[id];
        graphic.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><use href="#'+symbol+'"/></svg>';
        link.append(graphic,copy,el("span","ap-arrow","›"));panel.append(link);
      }
      const files=el("div","ap-footer");panel.append(files);
      actions(files,filePicker(files,"application/json,.json","Импорт|Import",importProfile),button("Экспорт|Export",exportProfile),button("Сброс|Reset",()=>navigate("reset")));
    }else{
      const title=routes[page]?.[0]||(page==="profiles"?"Мои профили|My profiles":"Восстановление|Recovery");
      const back=button("‹  "+l(title),()=>navigate("home"),"ap-back");
      back.setAttribute("aria-label",l("Назад|Back")+" · "+l(title));panel.append(back);
      if(page==="profiles"){
            const library=section("Мои профили|My profiles");
    for(const p of profiles){
      const b=button(p.name,async()=>{if(p.id!==selected&&(same(draft,saved())||await approve("Сменить профиль?|Switch profile?")))switchTo(p.theme,p.id)},"set-button ap-preset");b.prepend(swatch(p.theme));b.setAttribute("aria-pressed",String(p.id===selected));library.append(b);
    }
    const selectedProfile=profiles.find(p=>p.id===selected);
    const ops=[button(selectedProfile?"Дублировать|Duplicate":"Создать профиль|Create profile",createProfile)];
    if(selectedProfile)ops.push(button("Переименовать|Rename",async()=>{const name=await askName(selectedProfile.name);if(name){selectedProfile.name=name;persist();render()}}),button("Удалить|Delete",()=>removeProfile(selectedProfile)));
    actions(library,...ops);

      }else if(page==="reset"){
        const files=section("Восстановление оформления|Restore appearance");
            actions(files,button("К сохранённому|Revert to saved",async()=>{if(await approve("Вернуться к сохранённому оформлению?|Restore saved appearance?")){remember();draft=copy(saved());paint();persist();render()}}),
      button("К исходному пресету|Restore preset",async()=>{if(await approve("Восстановить пресет?|Restore preset?")){remember();draft=fresh(draft.base);paint();persist();render()}}),button("Стандартное оформление|Default appearance",()=>choose("dark")));
    files.append(el("p","set-note",l("Ctrl + Alt + Shift + 0 включает стандартную тему. Сохранённые профили остаются в библиотеке.|Ctrl + Alt + Shift + 0 restores the default theme. Saved profiles stay in your library.")));

      }else if(page==="wallpaper"){
        renderWallpaper();
      }else if(page==="glass"){
        const body=section("Предпросмотр|Preview");
        body.append(el("div","ap-wall-sample ap-glass-demo"));syncWallpaperPreview();
        block("Стеклянный эффект|Glass effect",["frost","surfaceAlpha","controlAlpha","frostBlur","borderAlpha","hoverAlpha"]);
      }else if(page==="general"){
        makePreview(section("Предпросмотр|Preview"));block("Общий стиль|General style",["accent","text","muted","line","radius"]);
      }else{
        objectEditor();
      }
    }
    toolbar();
    status();
  }
  function restore(data,legacy){
    if(ready)return;
    draft=fresh(legacy==="light"?"light":"dark");
    if(data!=null)try{
      if(!dict(data)||data.version!==1||!Array.isArray(data.profiles))throw Error();
      for(const p of data.profiles)try{
        if(!dict(p)||typeof p.id!=="string"||typeof p.name!=="string"||!p.name.trim()||p.name.length>80)throw Error();
        profiles.push({id:p.id,name:p.name,theme:validate(p.theme)});
      }catch{backupOriginal=true}
      const current=validate(data.draft);draft=current;selected=profiles.some(p=>p.id===data.selected)?data.selected:null;
      if(backupOriginal)toast(l("Часть профилей повреждена. Исходная библиотека будет сохранена отдельно.|Some profiles are damaged. The original library will be backed up."));
    }catch{backupOriginal=true;toast(l("Не удалось прочитать оформление. Включена стандартная тема.|Could not read appearance. Default theme loaded."))}
    ready=true;paint();render();
  }
  document.addEventListener("keydown",event=>{
    if(event.ctrlKey&&event.altKey&&event.shiftKey&&event.code==="Digit0"&&ready){
      event.preventDefault();
      if(!same(draft,saved()))profiles.push({id:crypto.randomUUID(),name:l("Перед восстановлением|Before recovery"),theme:copy(draft)});
      switchTo(fresh(),null);
    }
  });
  return {restore,choose,open(){if(!mounted){mounted=true;render()}},languageChanged(){render()}};
})();
